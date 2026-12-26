#!/usr/bin/env python3
# Palmier dattier dessiné (aucun être vivant) : crépuscule ou nuit, palmes qui bougent au vent,
# régimes de dattes, dattes qui tombent, source qui jaillit au pied.
# Usage : python3 palmier.py <crepuscule|nuit> <secondes> | ffmpeg -f rawvideo -pix_fmt rgb24 -s 1080x1920 -r 30 -i - ...
import sys, math, random
import cairocffi as cairo
import numpy as np

W, H, FPS = 1080, 1920, 30
mode = sys.argv[1] if len(sys.argv) > 1 else 'crepuscule'
secs = float(sys.argv[2]) if len(sys.argv) > 2 else 10
nuit = mode == 'nuit'
rnd = random.Random(7)
HOR = 1430  # ligne d'horizon

def grad(ctx, y0, y1, stops):
    g = cairo.LinearGradient(0, y0, 0, y1)
    for o, c in stops: g.add_color_stop_rgb(o, *[x / 255 for x in c])
    return g

# ---------- fond fixe : ciel, astre, étoiles, dunes
bg = cairo.ImageSurface(cairo.FORMAT_RGB24, W, H)
c = cairo.Context(bg)
if nuit:
    c.set_source(grad(c, 0, HOR, [(0, (4, 8, 22)), (0.6, (12, 22, 52)), (1, (36, 52, 92))]))
else:
    c.set_source(grad(c, 0, HOR, [(0, (10, 20, 52)), (0.45, (58, 40, 92)), (0.78, (196, 98, 70)), (1, (246, 176, 96))]))
c.paint()
stars = [(rnd.uniform(0, W), rnd.uniform(0, HOR * (0.9 if nuit else 0.45)), rnd.uniform(0.6, 2.2), rnd.uniform(0, 6.28)) for _ in range(420 if nuit else 90)]
if nuit:  # croissant de lune
    c.save(); c.translate(250, 330)
    g = cairo.RadialGradient(0, 0, 0, 0, 0, 260); g.add_color_stop_rgba(0, 0.75, 0.8, 1, 0.22); g.add_color_stop_rgba(1, 0.75, 0.8, 1, 0)
    c.set_source(g); c.arc(0, 0, 260, 0, 6.29); c.fill()
    c.push_group(); c.set_source_rgb(0.96, 0.94, 0.84); c.arc(0, 0, 70, 0, 6.29); c.fill()
    c.set_operator(cairo.OPERATOR_CLEAR); c.arc(30, -18, 64, 0, 6.29); c.fill(); c.pop_group_to_source(); c.paint(); c.restore()
else:  # soleil qui se couche
    g = cairo.RadialGradient(820, HOR, 0, 820, HOR, 520); g.add_color_stop_rgba(0, 1, 0.86, 0.55, 0.9); g.add_color_stop_rgba(0.25, 1, 0.66, 0.35, 0.35); g.add_color_stop_rgba(1, 1, 0.5, 0.3, 0)
    c.set_source(g); c.rectangle(0, 0, W, HOR); c.fill()
    c.set_source_rgb(1, 0.9, 0.66); c.arc(820, HOR + 10, 95, math.pi, 2 * math.pi); c.fill()
# dunes en couches
def dune(y, amp, ph, col):
    c.move_to(0, H)
    for x in range(0, W + 21, 20): c.line_to(x, y + amp * math.sin(x / 260 + ph) + amp * 0.4 * math.sin(x / 97 + ph * 2))
    c.line_to(W, H); c.close_path(); c.set_source_rgb(*[v / 255 for v in col]); c.fill()
if nuit:
    dune(HOR - 20, 28, 0.5, (22, 26, 44)); dune(HOR + 60, 34, 2.1, (30, 30, 46)); dune(HOR + 200, 40, 4.0, (40, 36, 48))
else:
    dune(HOR - 20, 28, 0.5, (122, 62, 58)); dune(HOR + 60, 34, 2.1, (92, 48, 44)); dune(HOR + 200, 40, 4.0, (64, 36, 34))
bg.flush()

# ---------- le palmier
BASE, TOP = (600, 1610), (520, 560)
CTRL = (470, 1100)
def bez(t):
    x = (1 - t) ** 2 * BASE[0] + 2 * (1 - t) * t * CTRL[0] + t * t * TOP[0]
    y = (1 - t) ** 2 * BASE[1] + 2 * (1 - t) * t * CTRL[1] + t * t * TOP[1]
    return x, y
SIL = (0.06, 0.07, 0.09) if nuit else (0.13, 0.08, 0.08)
RIM = (0.45, 0.55, 0.85) if nuit else (1.0, 0.62, 0.32)
FR = [(i * 360 / 17 + rnd.uniform(-8, 8), rnd.uniform(360, 480), rnd.uniform(0, 6.28)) for i in range(17)]
CL = []  # régimes de dattes : position relative au cœur, dattes (dx, dy, r, teinte)
for cx, cy in [(-70, 70), (20, 95), (95, 60)]:
    CL.append((cx, cy, [(rnd.gauss(0, 22), abs(rnd.gauss(0, 30)) + 10, rnd.uniform(8, 12), rnd.uniform(0, 1)) for _ in range(38)]))
falls = [(1.2 + k * 2.6 + rnd.uniform(-0.4, 0.4), rnd.randrange(3)) for k in range(int(secs / 2.6) + 2)]
POOL = (700, 1680)

def trunk(c):
    pts_l, pts_r = [], []
    for i in range(41):
        t = i / 40; x, y = bez(t); w = 34 - 12 * t
        x2, y2 = bez(min(1, t + 0.01)); ang = math.atan2(y2 - y, x2 - x) + math.pi / 2
        pts_l.append((x + math.cos(ang) * w, y + math.sin(ang) * w)); pts_r.append((x - math.cos(ang) * w, y - math.sin(ang) * w))
    c.move_to(*pts_l[0])
    for p in pts_l[1:]: c.line_to(*p)
    for p in reversed(pts_r): c.line_to(*p)
    c.close_path(); c.set_source_rgb(*SIL); c.fill()
    c.set_line_width(3)
    for i in range(2, 40, 2):  # anneaux de l'écorce
        c.set_source_rgba(*RIM, 0.18 + 0.1 * (i % 4 == 0))
        c.move_to(*pts_l[i]); c.curve_to(pts_l[i][0], pts_l[i][1] + 8, pts_r[i][0], pts_r[i][1] + 8, *pts_r[i]); c.stroke()

def frond(c, cx, cy, ang, ln, sway):
    a = math.radians(ang) + sway
    droop = 0.55 + 0.35 * abs(math.cos(a))
    pts = []
    for i in range(25):
        s = i / 24; d = ln * s
        x = cx + math.cos(a) * d
        y = cy - math.sin(a) * d * 0.55 + droop * (d * d) / ln * 0.9 - 40 * s
        pts.append((x, y))
    c.set_source_rgb(*SIL); c.set_line_cap(cairo.LINE_CAP_ROUND)
    for i in range(len(pts) - 1):
        c.set_line_width(9 * (1 - i / 24) + 2); c.move_to(*pts[i]); c.line_to(*pts[i + 1]); c.stroke()
    for i in range(3, 24):  # folioles
        x, y = pts[i]; x2, y2 = pts[i + 1]; t = math.atan2(y2 - y, x2 - x); L = 70 * math.sin(math.pi * i / 25) + 12
        for sd in (1, -1):
            u = t + sd * 0.9 + 0.5
            c.set_line_width(7 * (1 - i / 30)); c.move_to(x, y); c.line_to(x + math.cos(u) * L, y + math.sin(u) * L); c.set_source_rgb(*SIL); c.stroke()
        if i % 3 == 0:
            c.set_source_rgba(*RIM, 0.22); c.set_line_width(1.5); c.move_to(x, y); c.line_to(x + math.cos(t + 1.4) * L * 0.8, y + math.sin(t + 1.4) * L * 0.8); c.stroke()

def date(c, x, y, r, h, al=1.0):
    col = (0.55 + 0.25 * h, 0.27 + 0.12 * h, 0.07) if not nuit else (0.38 + 0.15 * h, 0.2, 0.1)
    c.save(); c.translate(x, y); c.scale(0.72, 1)
    g = cairo.RadialGradient(-r * 0.3, -r * 0.4, 1, 0, 0, r)
    g.add_color_stop_rgba(0, min(1, col[0] + 0.3), min(1, col[1] + 0.25), col[2] + 0.1, al); g.add_color_stop_rgba(1, *col, al)
    c.set_source(g); c.arc(0, 0, r, 0, 6.29); c.fill(); c.restore()

def water(c, t):
    px, py = POOL
    g = cairo.LinearGradient(0, py - 50, 0, py + 50)
    if nuit: g.add_color_stop_rgb(0, 0.12, 0.2, 0.4); g.add_color_stop_rgb(1, 0.05, 0.09, 0.2)
    else: g.add_color_stop_rgb(0, 0.95, 0.66, 0.42); g.add_color_stop_rgb(1, 0.45, 0.32, 0.42)
    c.save(); c.translate(px, py); c.scale(1, 0.22); c.arc(0, 0, 230, 0, 6.29); c.restore(); c.set_source(g); c.fill_preserve()
    c.set_source_rgba(*RIM, 0.35); c.set_line_width(3); c.stroke()
    for k in range(4):  # anneaux de la source qui jaillit
        ph = (t * 0.6 + k / 4) % 1
        c.save(); c.translate(px - 40, py); c.scale(1, 0.22); c.arc(0, 0, 20 + 200 * ph, 0, 6.29); c.restore()
        c.set_source_rgba(1, 1, 1, 0.45 * (1 - ph)); c.set_line_width(2.5); c.stroke()
    for k in range(10):  # reflets qui scintillent
        x = px - 180 + (k * 41 + t * 30 * (1 + k % 3)) % 360; y = py - 30 + (k * 13) % 55
        c.set_source_rgba(1, 1, 1, 0.25 + 0.2 * math.sin(t * 3 + k)); c.set_line_width(2); c.move_to(x, y); c.line_to(x + 26, y); c.stroke()
    # bouillonnement au centre de la source
    for k in range(7):
        a = t * 5 + k; c.set_source_rgba(1, 1, 1, 0.5); c.arc(px - 40 + 14 * math.cos(a * 1.3), py - 8 - abs(10 * math.sin(a)), 3.5, 0, 6.29); c.fill()
    # filet d'eau qui s'en va vers le bas
    c.set_source(g); c.move_to(px + 170, py + 18)
    c.curve_to(px + 260, py + 80, px + 200, py + 160, px + 330, H); c.line_to(px + 380, H); c.curve_to(px + 250, py + 160, px + 310, py + 80, px + 215, py + 10); c.close_path(); c.fill()

out = sys.stdout.buffer
N = int(round(secs * FPS))
for f in range(N):
    t = f / FPS
    s = cairo.ImageSurface(cairo.FORMAT_RGB24, W, H); c = cairo.Context(s)
    c.set_source_surface(bg); c.paint()
    for x, y, r, p in stars:
        c.set_source_rgba(1, 1, 0.95, (0.35 + 0.35 * math.sin(t * 2 + p)) * (1 if nuit else 0.6)); c.arc(x, y, r, 0, 6.29); c.fill()
    water(c, t)
    trunk(c)
    sw = 0.045 * math.sin(2 * math.pi * t / 4.6) + 0.018 * math.sin(2 * math.pi * t / 1.9)
    cx, cy = TOP[0] + 30 * sw, TOP[1] + 6 * sw
    order = sorted(FR, key=lambda fr: math.sin(math.radians(fr[0])))
    for k, (ang, ln, ph) in enumerate(order):
        if math.sin(math.radians(ang)) < -0.2: frond(c, cx, cy, ang, ln, sw * (1.3 + 0.4 * math.sin(ph)))
    for ox, oy, ds in CL:  # régimes de dattes sous le cœur
        bx, by = cx + ox + 40 * sw, cy + oy
        c.set_source_rgba(0.55, 0.35, 0.12, 0.9); c.set_line_width(3)
        for dx, dy, r, h in ds[::4]: c.move_to(cx + ox * 0.5, cy + 20); c.line_to(bx + dx, by + dy); c.stroke()
        for dx, dy, r, h in ds: date(c, bx + dx, by + dy, r, h)
    for ang, ln, ph in order:
        if math.sin(math.radians(ang)) >= -0.2: frond(c, cx, cy, ang, ln, sw * (1.3 + 0.4 * math.sin(ph)))
    c.set_source_rgb(*SIL); c.arc(cx, cy, 30, 0, 6.29); c.fill()
    for t0, k in falls:  # dattes qui tombent jusqu'au pied du palmier
        dt = t - t0
        if 0 <= dt < 2.2:
            ox, oy, ds = CL[k]; x0, y0 = cx + ox, cy + oy + 40; yl = POOL[1] - 60 + 25 * k
            y = y0 + 0.5 * 1600 * dt * dt; x = x0 + 30 * dt
            if y > yl: y = yl
            date(c, x, y, 11, 0.6, 1.0 if dt < 1.8 else max(0, (2.2 - dt) / 0.4))
    s.flush()
    a = np.frombuffer(s.get_data(), np.uint8).reshape(H, W, 4)
    out.write(np.ascontiguousarray(a[:, :, [2, 1, 0]]).tobytes())
