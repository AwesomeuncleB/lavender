// Built-in background diagrams, drawn in code so they are always sharp.
// Each function draws on a context sized w x h (logical pixels).

const INK = '#2B1856';
const SOFT = '#D9CCEE';
const OLIVE = '#66733D';

function label(ctx, text, x, y, size = 30, color = INK, align = 'center') {
  ctx.fillStyle = color;
  ctx.font = `600 ${size}px Nunito, system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
}

export const DIAGRAMS = {
  graph: {
    name: 'Graph paper',
    draw(ctx, w, h) {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, h);
      const step = 40;
      for (let x = 0; x <= w; x += step) {
        ctx.strokeStyle = x % (step * 5) === 0 ? '#BBA8DE' : '#E6DDF4';
        ctx.lineWidth = x % (step * 5) === 0 ? 2 : 1;
        ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, h); ctx.stroke();
      }
      for (let y = 0; y <= h; y += step) {
        ctx.strokeStyle = y % (step * 5) === 0 ? '#BBA8DE' : '#E6DDF4';
        ctx.lineWidth = y % (step * 5) === 0 ? 2 : 1;
        ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(w, y + 0.5); ctx.stroke();
      }
    },
  },

  numberLine: {
    name: 'Number line',
    draw(ctx, w, h) {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, h);
      const y = h / 2;
      const left = 90;
      const right = w - 90;
      const n = 20; // -10 .. 10
      const gap = (right - left) / n;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(left - 40, y); ctx.lineTo(right + 40, y); ctx.stroke();
      for (const dir of [-1, 1]) {
        const x = dir < 0 ? left - 40 : right + 40;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - dir * 22, y - 14); ctx.moveTo(x, y); ctx.lineTo(x - dir * 22, y + 14); ctx.stroke();
      }
      for (let i = 0; i <= n; i++) {
        const x = left + i * gap;
        const v = i - 10;
        ctx.lineWidth = v === 0 ? 4 : 3;
        ctx.beginPath(); ctx.moveTo(x, y - (v % 5 === 0 ? 24 : 14)); ctx.lineTo(x, y + (v % 5 === 0 ? 24 : 14)); ctx.stroke();
        label(ctx, String(v), x, y + 58, v === 0 ? 34 : 28, v === 0 ? OLIVE : INK);
      }
    },
  },

  fractions: {
    name: 'Fractions',
    draw(ctx, w, h) {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, h);
      // Fraction wall: one whole down to eighths.
      const rows = [1, 2, 3, 4, 6, 8];
      const left = 120;
      const top = 70;
      const width = w - 200;
      const rowH = (h - 140) / rows.length;
      const fills = ['#EAE1F7', '#DCCDF3', '#E3E8CF', '#D2DAB4', '#E9DFF5', '#DDE3C4'];
      rows.forEach((d, r) => {
        const y = top + r * rowH;
        for (let i = 0; i < d; i++) {
          const x = left + (i * width) / d;
          ctx.fillStyle = fills[r];
          ctx.fillRect(x, y, width / d, rowH - 10);
          ctx.strokeStyle = INK;
          ctx.lineWidth = 3;
          ctx.strokeRect(x, y, width / d, rowH - 10);
          label(ctx, d === 1 ? '1' : `1/${d}`, x + width / d / 2, y + (rowH - 10) / 2, 28);
        }
        label(ctx, d === 1 ? 'whole' : `${['', '', 'halves', 'thirds', 'quarters', '', 'sixths', '', 'eighths'][d]}`, left - 14, y + (rowH - 10) / 2, 22, OLIVE, 'right');
      });
    },
  },

  plant: {
    name: 'Parts of a plant',
    draw(ctx, w, h) {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, h);
      const cx = w * 0.42;
      const ground = h * 0.66;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Soil
      ctx.fillStyle = '#F1E7D8';
      ctx.fillRect(0, ground, w, h - ground);
      ctx.strokeStyle = '#B59A78';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(0, ground); ctx.lineTo(w, ground); ctx.stroke();

      // Roots
      ctx.strokeStyle = '#8A6A45';
      ctx.lineWidth = 6;
      const roots = [[-90, 150], [-40, 200], [0, 230], [50, 190], [100, 140]];
      for (const [dx, dy] of roots) {
        ctx.beginPath(); ctx.moveTo(cx, ground);
        ctx.quadraticCurveTo(cx + dx * 0.3, ground + dy * 0.6, cx + dx, ground + dy); ctx.stroke();
      }

      // Stem
      ctx.strokeStyle = OLIVE;
      ctx.lineWidth = 14;
      ctx.beginPath(); ctx.moveTo(cx, ground); ctx.bezierCurveTo(cx - 20, ground - 150, cx + 20, ground - 280, cx, ground - 400); ctx.stroke();

      // Leaves
      const leaf = (x, y, dir, size) => {
        ctx.fillStyle = '#8A9A52';
        ctx.strokeStyle = '#4E5A2C';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + dir * size * 0.5, y - size * 0.55, x + dir * size, y - size * 0.1);
        ctx.quadraticCurveTo(x + dir * size * 0.5, y + size * 0.3, x, y);
        ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + dir * size * 0.85, y - size * 0.12); ctx.stroke();
      };
      leaf(cx - 4, ground - 170, -1, 150);
      leaf(cx + 4, ground - 260, 1, 140);

      // Flower
      const fy = ground - 430;
      ctx.fillStyle = '#B79CE6';
      ctx.strokeStyle = '#4B2A85';
      ctx.lineWidth = 3;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        ctx.beginPath();
        ctx.ellipse(cx + Math.cos(a) * 52, fy + Math.sin(a) * 52, 44, 24, a, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
      }
      ctx.fillStyle = '#E8C547';
      ctx.beginPath(); ctx.arc(cx, fy, 34, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

      // Labels with pointer lines
      const tag = (text, fromX, fromY, toX) => {
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.5;
        ctx.setLineDash([8, 8]);
        ctx.beginPath(); ctx.moveTo(fromX, fromY); ctx.lineTo(toX - 12, fromY); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = INK;
        ctx.beginPath(); ctx.arc(fromX, fromY, 6, 0, Math.PI * 2); ctx.fill();
        label(ctx, text, toX, fromY, 36, INK, 'left');
      };
      const tx = w * 0.68;
      tag('Flower', cx + 100, fy, tx);
      tag('Leaf', cx + 120, ground - 285, tx);
      tag('Stem', cx + 8, ground - 110, tx);
      tag('Roots', cx + 80, ground + 120, tx);
      label(ctx, 'Parts of a plant', 60, 60, 40, '#4B2A85', 'left');
    },
  },
};
