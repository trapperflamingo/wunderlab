// Drawn stand-ins for photos, so the demo lab has pictures without shipping any.
type Paint = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;

const agar: Paint = (ctx, w, h) => {
  const cx = w / 2,
    cy = h / 2,
    r = Math.min(w, h) * 0.4;
  ctx.beginPath();
  ctx.arc(cx, cy, r + 8, 0, Math.PI * 2);
  ctx.fillStyle = '#1e293b';
  ctx.fill();
  const g = ctx.createRadialGradient(cx, cy, 8, cx, cy, r);
  g.addColorStop(0, '#b45309');
  g.addColorStop(1, '#451a03');
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(248,250,252,0.88)';
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    const len = r * (0.55 + (i % 5) * 0.08);
    ctx.lineWidth = i % 3 === 0 ? 2.2 : 1.1;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
    ctx.stroke();
  }
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.12, 0, Math.PI * 2);
  ctx.fill();
};

const grain: Paint = (ctx, w, h) => {
  const jx = w * 0.25,
    jy = h * 0.15,
    jw = w * 0.5,
    jh = h * 0.72;
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(jx, jy, jw, jh);
  ctx.fillStyle = '#334155';
  ctx.fillRect(jx + jw * 0.1, jy - 20, jw * 0.8, 22);
  for (let i = 0; i < 180; i++) {
    const gx = jx + 14 + ((i * 73) % (jw - 28));
    const gy = jy + 18 + ((i * 47) % (jh - 36));
    ctx.fillStyle = i % 4 === 0 ? '#a16207' : '#ffffff';
    ctx.beginPath();
    ctx.ellipse(gx, gy, 9, 5, (i % 6) * 0.5, 0, Math.PI * 2);
    ctx.fill();
  }
};

const oyster: Paint = (ctx, w, h) => {
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(w * 0.1, h * 0.22, w * 0.38, h * 0.62);
  const caps = [
    { x: 0.56, y: 0.36, rx: 0.16, ry: 0.09 },
    { x: 0.64, y: 0.48, rx: 0.19, ry: 0.11 },
    { x: 0.54, y: 0.58, rx: 0.17, ry: 0.1 },
    { x: 0.68, y: 0.66, rx: 0.15, ry: 0.08 },
  ];
  caps.forEach((cap) => {
    const g = ctx.createRadialGradient(w * cap.x, h * cap.y, 4, w * cap.x, h * cap.y, w * cap.rx);
    g.addColorStop(0, '#94a3b8');
    g.addColorStop(1, '#334155');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(w * cap.x, h * cap.y, w * cap.rx, h * cap.ry, -0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.stroke();
  });
};

const lionsmane: Paint = (ctx, w, h) => {
  ctx.fillStyle = '#181226';
  ctx.fillRect(w * 0.14, h * 0.24, w * 0.72, h * 0.56);
  const puffs = [
    { x: 0.42, y: 0.46, r: 0.14 },
    { x: 0.56, y: 0.42, r: 0.15 },
    { x: 0.5, y: 0.56, r: 0.16 },
    { x: 0.62, y: 0.56, r: 0.12 },
  ];
  puffs.forEach((pf) => {
    const g = ctx.createRadialGradient(w * pf.x, h * pf.y - 8, 4, w * pf.x, h * pf.y, w * pf.r);
    g.addColorStop(0, '#fffdf7');
    g.addColorStop(0.7, '#e7e2d4');
    g.addColorStop(1, '#a89f8c');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(w * pf.x, h * pf.y, w * pf.r, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.strokeStyle = 'rgba(255,253,245,0.65)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 90; i++) {
    const sx = w * (0.3 + ((i * 37) % 42) / 100);
    const sy = h * (0.36 + ((i * 23) % 30) / 100);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx, sy + 14 + (i % 9));
    ctx.stroke();
  }
};

const PAINT = { agar, grain, oyster, lionsmane };

export function demoPhoto(kind: keyof typeof PAINT): { data_url: string; thumbnail_url: string } {
  const draw = (w: number, h: number) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!; // a 2D canvas context is always available
    ctx.fillStyle = '#090e16';
    ctx.fillRect(0, 0, w, h);
    PAINT[kind](ctx, w, h);
    return c.toDataURL('image/jpeg', 0.84);
  };
  return { data_url: draw(800, 600), thumbnail_url: draw(360, 270) };
}
