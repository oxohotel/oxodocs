import numpy as np, wave, sys
# Música ambiental sintetizada: acordes suaves que cambian despacio, sin derechos de autor.
sr = 44100; dur = float(sys.argv[1]); n = int(sr * dur); t = np.arange(n) / sr
acordes = [[220.00, 277.18, 329.63, 493.88], [196.00, 246.94, 293.66, 440.00], [174.61, 220.00, 261.63, 392.00], [196.00, 246.94, 329.63, 392.00]]
largo = 12.0; y = np.zeros(n)
for i, ac in enumerate(acordes * int(dur / (largo * 4) + 2)):
    a, b = int(i * largo * sr), int((i + 1) * largo * sr + 3 * sr)
    if a >= n: break
    b = min(b, n); tt = np.arange(b - a) / sr
    env = np.minimum(1, tt / 4.0) * np.minimum(1, (largo + 3 - tt) / 4.0)
    for f in ac:
        for det, amp in ((1.0, 1.0), (1.004, .7), (0.996, .7)):
            y[a:b] += amp * np.sin(2 * np.pi * f * det * tt + np.sin(2 * np.pi * .13 * tt)) * env * 0.05
    y[a:b] += np.sin(2 * np.pi * (ac[0] / 2) * tt) * env * 0.07
y *= np.minimum(1, t / 3.0) * np.minimum(1, (dur - t) / 4.0)
eco = np.zeros(n); retraso = int(sr * 0.45)
for k, g in ((1, .5), (2, .3), (3, .18)): eco[k * retraso:] += y[:n - k * retraso] * g
y = y + eco; y /= max(1e-6, np.abs(y).max()); y = (y * 0.9 * 32767).astype(np.int16)
with wave.open(sys.argv[2], 'wb') as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes(y.tobytes())
