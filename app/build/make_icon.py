"""Gera o icone do Transmissao P2P (marca: duas telas ligadas = transmissao P2P)."""
from PIL import Image, ImageDraw

S = 1024
SS = 4                      # supersampling
W = S * SS

BG = (10, 11, 13, 255)      # #0A0B0D
INK = (236, 238, 241, 255)  # #ECEEF1
SIG = (61, 224, 160, 255)   # #3DE0A0

img = Image.new('RGBA', (W, W), (0, 0, 0, 0))
d = ImageDraw.Draw(img)


def rr(x0, y0, x1, y1, r, **kw):
    d.rounded_rectangle([x0 * W, y0 * W, x1 * W, y1 * W], radius=r * W, **kw)


# base (squircle cheia)
rr(0.02, 0.02, 0.98, 0.98, 0.225, fill=BG)
# fio de luz no topo
rr(0.02, 0.02, 0.98, 0.98, 0.225, outline=(255, 255, 255, 26), width=int(0.006 * W))

# tela grande (contorno)
rr(0.175, 0.195, 0.625, 0.525, 0.085, outline=INK, width=int(0.052 * W))
# tela pequena (cheia, cor do sinal)
rr(0.525, 0.565, 0.835, 0.845, 0.075, fill=SIG)
# ligação entre as duas
d.line([(0.435 * W, 0.545 * W), (0.545 * W, 0.545 * W)], fill=(236, 238, 241, 110), width=int(0.035 * W))

ico = img.resize((S, S), Image.LANCZOS)

import os
base = os.path.dirname(os.path.abspath(__file__))
ico.save(os.path.join(base, 'icon.png'))
tamanhos = [(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (24, 24), (16, 16)]
ico.save(os.path.join(base, 'icone.ico'), format='ICO', sizes=tamanhos)
print('icon.png', os.path.getsize(os.path.join(base, 'icon.png')), 'bytes')
print('icone.ico', os.path.getsize(os.path.join(base, 'icone.ico')), 'bytes')