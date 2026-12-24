#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
直播回放 → 本地离线转写（ffmpeg 拉流转 16k 单声道 wav + SenseVoice int8 / sherpa-onnx）
音频与转写全程在本机处理，不上传任何云端转写服务。
输出每行：`[MM:SS-MM:SS] 文本`（超过 59 分钟时分钟数继续累加，如 75:00）。
"""
import os, sys, re, time, json, wave, argparse, subprocess, tempfile

def log(*a): print(*a, file=sys.stderr, flush=True)

def find_model(arg):
    cands = []
    if arg: cands.append(arg)
    if os.environ.get('SENSEVOICE_DIR'): cands.append(os.environ['SENSEVOICE_DIR'])
    cands.append(os.path.join(os.path.expanduser('~'), '.workbuddy', 'cache', 'sensevoice'))
    for d in cands:
        if os.path.exists(os.path.join(d, 'model.int8.onnx')) and os.path.exists(os.path.join(d, 'tokens.txt')):
            return d
    return None

def find_ffmpeg():
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        pass
    return 'ffmpeg'

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36'

def download_audio(m3u8, workdir):
    os.makedirs(workdir, exist_ok=True)
    wav = os.path.join(workdir, 'audio_16k.wav')
    if os.path.exists(wav) and os.path.getsize(wav) > 1000:
        log('[audio] reuse', wav, os.path.getsize(wav), 'bytes'); return wav
    cmd = [find_ffmpeg(), '-y', '-hide_banner', '-loglevel', 'error', '-user_agent', UA,
           '-i', m3u8, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wav]
    log('[ffmpeg] extracting audio...')
    t0 = time.time()
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0 or not os.path.exists(wav) or os.path.getsize(wav) < 1000:
        msg = (r.stderr or '').strip()[:500]
        raise RuntimeError('ffmpeg 下载/转码失败（回放链接可能已过期或无声音）：' + msg)
    log('[ffmpeg] done %.1fs, %.1f MB' % (time.time() - t0, os.path.getsize(wav) / 1048576))
    return wav

def transcribe(wav, model_dir, step_sec, out_path):
    import numpy as np
    import sherpa_onnx
    t0 = time.time()
    rec = sherpa_onnx.OfflineRecognizer.from_sense_voice(
        model=os.path.join(model_dir, 'model.int8.onnx'), tokens=os.path.join(model_dir, 'tokens.txt'),
        num_threads=4, use_itn=True, language='zh', debug=False)
    log('[asr] model loaded %.1fs' % (time.time() - t0))
    w = wave.open(wav, 'rb'); sr = w.getframerate(); raw = w.readframes(w.getnframes()); w.close()
    if sr != 16000: raise RuntimeError('需要 16k 单声道 wav，实际采样率 %s' % sr)
    a = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    step = int(step_sec * sr); total = len(a); n = 0
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    with open(out_path, 'w', encoding='utf-8') as f:
        for i in range(0, total, step):
            seg = a[i:i + step]
            if len(seg) < 1600: continue
            st = rec.create_stream(); st.accept_waveform(sr, seg); rec.decode_stream(st)
            txt = re.sub(r'<\|[^|]*\|>', '', st.result.text).strip()
            if not txt: continue
            s = i / sr; e = min(i + step, total) / sr
            f.write('[%02d:%02d-%02d:%02d] %s\n' % (int(s // 60), int(s % 60), int(e // 60), int(e % 60), txt)); n += 1
            if n % 15 == 0: log('[asr] lines %d pos %ds elapsed %.0fs' % (n, int(e), time.time() - t0))
    dur = total / sr
    log('[asr] DONE %d lines, audio %.1f min, elapsed %.1fs -> %s' % (n, dur / 60, time.time() - t0, out_path))
    return n, dur

def extract_replay_url(dj, room_id):
    data = json.load(open(dj, encoding='utf-8'))
    if room_id and room_id in data and isinstance(data[room_id], dict):
        return ((data[room_id].get('replay') or {}).get('data') or {}).get('replay_url') or ''
    return ((data.get('replay') or {}).get('data') or {}).get('replay_url') or ''

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--m3u8', default='')
    ap.add_argument('--room-id', default='')
    ap.add_argument('--detail-json', default='')
    ap.add_argument('--audio', default='')
    ap.add_argument('--out', required=True)
    ap.add_argument('--model-dir', default='')
    ap.add_argument('--work-dir', default='')
    ap.add_argument('--step', type=float, default=20.0)
    ap.add_argument('--keep-wav', action='store_true')
    args = ap.parse_args()

    model_dir = find_model(args.model_dir)
    if not model_dir:
        log('找不到 SenseVoice 模型：请先运行 setup_asr.py')
        return 2
    wav = args.audio
    tmpdir = None
    try:
        if not wav:
            m3u8 = args.m3u8
            if not m3u8 and args.detail_json:
                m3u8 = extract_replay_url(args.detail_json, args.room_id)
            if not m3u8: raise RuntimeError('需要 --m3u8 或可读的 --detail-json（含 replay.data.replay_url）')
            tmpdir = args.work_dir or tempfile.mkdtemp(prefix='live_asr_')
            wav = download_audio(m3u8, tmpdir)
        n, dur = transcribe(wav, model_dir, args.step, args.out)
        print(json.dumps({'ok': True, 'lines': n, 'durationSec': round(dur, 1), 'out': args.out, 'model_dir': model_dir}, ensure_ascii=False))
        return 0
    except Exception as e:
        log('TRANSCRIBE_FAILED: ' + str(e))
        print(json.dumps({'ok': False, 'error': str(e)}, ensure_ascii=False))
        return 1
    finally:
        if tmpdir and not args.keep_wav:
            try:
                import shutil; shutil.rmtree(tmpdir, ignore_errors=True)
            except Exception: pass

if __name__ == '__main__':
    sys.exit(main())
