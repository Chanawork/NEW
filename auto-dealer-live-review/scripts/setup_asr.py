#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
准备本地离线语音转写模型（SenseVoice int8，模型文件只下载一次，音频与转写全程不外发）
用法：python setup_asr.py [--model-dir <dir>]
"""
import os, sys, argparse, urllib.request

def find_model(arg):
    cands = []
    if arg: cands.append(arg)
    if os.environ.get('SENSEVOICE_DIR'): cands.append(os.environ['SENSEVOICE_DIR'])
    cands.append(os.path.join(os.path.expanduser('~'), '.workbuddy', 'cache', 'sensevoice'))
    for d in cands:
        if os.path.exists(os.path.join(d, 'model.int8.onnx')) and os.path.exists(os.path.join(d, 'tokens.txt')):
            return d, cands
    return None, cands

def download(url, dest):
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    tmp = dest + '.part'
    print('downloading', url, '->', dest, flush=True)
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
    with urllib.request.urlopen(req, timeout=60) as r, open(tmp, 'wb') as f:
        total = int(r.headers.get('Content-Length') or 0)
        got = 0
        while True:
            chunk = r.read(1024 * 256)
            if not chunk: break
            f.write(chunk); got += len(chunk)
            if total and got % (10 * 1024 * 1024) < 1024 * 256:
                print('  %d / %d MB' % (got // 1048576, total // 1048576), flush=True)
    os.replace(tmp, dest)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--model-dir', default='')
    args = ap.parse_args()
    d, cands = find_model(args.model_dir)
    if d:
        print('MODEL_DIR=' + d); return 0
    target = args.model_dir or os.path.join(os.path.expanduser('~'), '.workbuddy', 'cache', 'sensevoice')
    base = 'https://hf-mirror.com/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/main/'
    try:
        for name in ['tokens.txt', 'model.int8.onnx']:
            dest = os.path.join(target, name)
            if not os.path.exists(dest):
                download(base + name, dest)
    except Exception as e:
        print('DOWNLOAD_FAILED: %s' % e, file=sys.stderr)
        for c in cands: print('  候选目录: ' + c, file=sys.stderr)
        return 1
    print('MODEL_DIR=' + target); return 0

if __name__ == '__main__':
    sys.exit(main())
