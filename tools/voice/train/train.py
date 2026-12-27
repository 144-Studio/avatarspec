# Trains the mouth listener: a small recurrent net from 26 mel bands to 15 visemes, looking a few frames ahead.
#   python train.py <data prefix>[,<another>] <out.json> [--ahead 6] [--hidden 48] [--seconds 60] [--lips 1.6] [--threads 4]
# The output is JSON with 8-bit weights, read by voice/listener.js.
import argparse
import base64
import json
import time

import numpy as np
import torch
from torch import nn

ap = argparse.ArgumentParser()
ap.add_argument('data')
ap.add_argument('out')
ap.add_argument('--ahead', type=int, default=6)
ap.add_argument('--hidden', type=int, default=48)
ap.add_argument('--seconds', type=float, default=60)
ap.add_argument('--lips', type=float, default=1.6)  # extra weight on p, b and m
ap.add_argument('--threads', type=int, default=4)
a = ap.parse_args()
torch.manual_seed(1)
torch.set_num_threads(a.threads)

sets = a.data.split(',')
meta = json.load(open(sets[0] + '.json'))
B, names = meta['bands'], meta['visemes']
X = torch.from_numpy(np.concatenate([np.fromfile(p + '.f32', dtype=np.float32).reshape(-1, B) for p in sets]))
Y = torch.from_numpy(np.concatenate([np.fromfile(p + '.u8', dtype=np.uint8) for p in sets]).astype(np.int64))
mean, std = X.mean(0), X.std(0)
X = (X - mean) / std

SEQ, BATCH = 200, 48
count = torch.bincount(Y, minlength=len(names)).float()
weight = (count.sum() / count.clamp(min=1)) ** 0.35
weight[names.index('PP')] *= a.lips
weight = weight / weight.mean()


class Net(nn.Module):
    def __init__(self):
        super().__init__()
        self.gru = nn.GRU(B, a.hidden, batch_first=True)
        self.head = nn.Linear(a.hidden, len(names))

    def forward(self, x):
        return self.head(self.gru(x)[0])


net = Net()
opt = torch.optim.AdamW(net.parameters(), lr=4e-3, weight_decay=1e-4)
start, step, running = time.time(), 0, 0.0
while (used := time.time() - start) < a.seconds:
    for g in opt.param_groups:
        g['lr'] = 4e-3 * max(0.03, 1 - used / a.seconds)
    at = torch.randint(0, len(X) - SEQ, (BATCH,))
    x = torch.stack([X[i:i + SEQ] for i in at])
    y = torch.stack([Y[i:i + SEQ] for i in at])
    out = net(x)[:, a.ahead:]  # frame t answers for frame t - ahead
    loss = nn.functional.cross_entropy(out.reshape(-1, len(names)), y[:, :SEQ - a.ahead].reshape(-1), weight=weight, label_smoothing=0.05)
    opt.zero_grad()
    loss.backward()
    nn.utils.clip_grad_norm_(net.parameters(), 1.0)
    opt.step()
    step += 1
    running = 0.98 * running + 0.02 * loss.item() if step > 1 else loss.item()
print(f'{step} steps, loss {running:.3f}, {sum(p.numel() for p in net.parameters())} weights')


def pack(t):
    t = t.detach().numpy().astype(np.float32)
    scale = float(np.abs(t).max() / 127) or 1.0
    q = np.clip(np.round(t / scale), -127, 127).astype(np.int8)
    return {'shape': list(t.shape), 'scale': round(scale, 8), 'q8': base64.b64encode(q.tobytes()).decode()}


g = net.gru
json.dump({
    'format': 'avatarspec-listener/1', 'visemes': names, 'bands': B, 'hidden': a.hidden, 'ahead': a.ahead,
    'mean': [round(v, 4) for v in mean.tolist()], 'std': [round(v, 4) for v in std.tolist()],
    'wi': pack(g.weight_ih_l0), 'wh': pack(g.weight_hh_l0), 'bi': pack(g.bias_ih_l0), 'bh': pack(g.bias_hh_l0),
    'wo': pack(net.head.weight), 'bo': pack(net.head.bias),
}, open(a.out, 'w'))
