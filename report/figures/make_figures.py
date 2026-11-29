#!/usr/bin/env python3
"""Regenerates the two report diagrams and (only if missing) the screenshot placeholders.
Usage (from the project root):   python3 report/figures/make_figures.py
Needs: matplotlib, Pillow.  Real screenshots you add to report/screenshots/ are never overwritten."""
import json, math, os
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

HERE = os.path.dirname(os.path.abspath(__file__))
SHOTS = os.path.join(HERE, '..', 'screenshots')

# ---- Figure 1: why the u seam breaks mip selection (pure maths, no game code needed) ----------------------------
def seam_figure():
    eps = 1e-3                                   # angular distance between two neighbouring pixels (radians)
    truth = eps / (2 * math.pi)                  # the true du per pixel
    fract = lambda x: x - math.floor(x)
    U = lambda a: math.atan2(math.sin(a), math.cos(a)) / (2 * math.pi) + 0.5   # u = atan2(x,z)/2pi + 0.5 for a point at azimuth a
    xs, dA, dB, chosen = [], [], [], []
    n = 7200
    for i in range(n):
        a = -math.pi + 2 * math.pi * i / n
        uA, uA2 = U(a), U(a + eps)
        uB, uB2 = fract(uA + 0.5), fract(uA2 + 0.5)
        a_, b_ = abs(uA2 - uA) / truth, abs(uB2 - uB) / truth
        xs.append(math.degrees(a)); dA.append(a_); dB.append(b_); chosen.append(min(a_, b_))
    fig, ax = plt.subplots(figsize=(9, 4.2))
    ax.semilogy(xs, dA, label='du/dx from u (naive)', lw=1.6)
    ax.semilogy(xs, dB, label='du/dx from u_B = fract(u + 0.5)', lw=1.6, alpha=0.8)
    ax.semilogy(xs, chosen, 'k--', label='seam-safe choice: smaller of the two', lw=1.4)
    ax.set_xlabel('azimuth of the pixel around the planet (degrees; 0 = facing the camera, ±180 = the seam)')
    ax.set_ylabel('derivative / true derivative')
    ax.set_title('Figure 1. Screen-space derivative of u near the seam (neighbouring pixels %.3f rad apart)' % eps, fontsize=10)
    ax.grid(True, which='both', alpha=0.3); ax.legend(loc='center left', fontsize=8)
    ax.annotate('naive u: up to 2π/ε ≈ %d× too large at the seam\n→ blurriest mip level → a line of wrong colour' % round(2 * math.pi / eps),
                xy=(180, max(dA)), xytext=(35, max(dA) / 6), arrowprops=dict(arrowstyle='->'), fontsize=8)
    ax.annotate('u_B has its own jump here,\nbut u is fine, so u is chosen', xy=(0, max(dB)), xytext=(-95, max(dB) / 6),
                arrowprops=dict(arrowstyle='->'), fontsize=8)
    fig.tight_layout(); fig.savefig(os.path.join(HERE, 'seam_derivative.png'), dpi=150); plt.close(fig)

# ---- Figure 2: chase camera lateral acceleration, segment design vs per-frame design -------------------------------
def chase_figure():
    d = json.load(open(os.path.join(HERE, 'chase_data.json')))
    o, n, m = d['old_segments'], d['new_per_frame'], d['metrics']
    fig, (a1, a2) = plt.subplots(2, 1, figsize=(9, 6), sharex=True)
    a1.plot(o['t'], o['ax'], lw=1.2, label='segments rebuilt every 0.4 s (max step %.0f u/s² per frame)' % m['old']['max_jump'])
    a1.plot(n['t'], n['ax'], lw=1.6, label='rebuilt every frame (max step %.0f u/s² per frame)' % m['new']['max_jump'])
    for k in range(1, 15): a1.axvline(0.4 * k, color='grey', lw=0.4, alpha=0.4)
    a1.set_ylabel('camera lateral acceleration (u/s²)'); a1.grid(alpha=0.3); a1.legend(fontsize=8)
    a1.set_title('Figure 2. Chase camera during a hard turn (grey lines = old 0.4 s segment joints)', fontsize=10)
    a2.plot(o['t'], o['lag'], lw=1.2, label='old: peak lag %.2f units' % m['old']['peak_lag'])
    a2.plot(n['t'], n['lag'], lw=1.6, label='new: peak lag %.2f units' % m['new']['peak_lag'])
    a2.set_xlabel('time (s)'); a2.set_ylabel('ship x − camera x (units)'); a2.grid(alpha=0.3); a2.legend(fontsize=8)
    fig.tight_layout(); fig.savefig(os.path.join(HERE, 'chase_acceleration.png'), dpi=150); plt.close(fig)

# ---- Screenshot placeholders (only created if the real file is not there yet) ------------------------------------
PLACEHOLDERS = {
    'fig3-seam-before-after.png': ['FIGURE 3 - CAPTURE THIS', 'Planet seam: left = fix OFF, right = fix ON.',
        'Temporarily replace  t.grad(gradX, gradY)  with  t  in src/render/tsl/sphUV.js,', 'let the planet rotate until the -Z meridian is on screen, capture; restore the line, capture again.'],
    'fig4-planet-approach.png': ['FIGURE 4 - CAPTURE THIS', 'Approaching the planet just before the win sphere:', 'Istanbul Park circuit, the strait, the day/night boundary and the city lights on the dark side.'],
    'fig5-bloom-particles.png': ['FIGURE 5 - CAPTURE THIS', 'A laser kill: laser bolt, bloom glow, fireball + sparks + debris,', 'and the engine exhaust trail behind the ship.'],
    'fig6-win-car.png': ['FIGURE 6 - CAPTURE THIS', 'The win screen about 3 s in: the F1 car after the transformation,', 'the planet turned so the circuit faces the ship, WIN text at the top.'],
}
def placeholders():
    from PIL import Image, ImageDraw, ImageFont
    os.makedirs(SHOTS, exist_ok=True)
    for name, lines in PLACEHOLDERS.items():
        path = os.path.join(SHOTS, name)
        if os.path.exists(path): continue
        im = Image.new('RGB', (1280, 720), (32, 36, 40)); dr = ImageDraw.Draw(im)
        big, small = ImageFont.load_default(size=44), ImageFont.load_default(size=26)
        dr.rectangle([6, 6, 1273, 713], outline=(225, 6, 0), width=4)
        y = 230
        for i, t in enumerate(lines):
            dr.text((60, y), t, fill=(255, 255, 255) if i else (225, 6, 0), font=big if i == 0 else small); y += 70 if i == 0 else 44
        im.save(path)

if __name__ == '__main__':
    seam_figure(); chase_figure(); placeholders(); print('figures written')