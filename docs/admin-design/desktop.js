'use strict';

// Reflow the reference geometry into the 1920 × 1080 desktop artboard.
window.wechatAdminDesktop = (() => {
  const desktopWidth = 1920;
  const desktopHeight = 1080;

  function accountY(y) {
    if (y < 72) return y;
    if (y < 191) return y + 14;
    if (y < 331) return y + 36;
    if (y < 413) return y + 58 + ((y - 331) * 8) / 82;
    if (y < 453) return 479 + ((y - 413) * 45) / 40;
    if (y < 765) return 524 + ((y - 453) * 65) / 52;
    if (y < 840) return 914 + ((y - 765) * 86) / 75;
    return y + 160;
  }

  function desktop(q, screen, panel) {
    const move = (o, dx, dy, dw = 0, dh = 0) => ({
      ...o,
      x: o.x + dx,
      y: o.y + dy,
      w: o.w + dw,
      h: o.h + dh,
    });
    const menuY = panel === 'more' ? q[0]?.y : 0;
    return q.map((o) => {
      const { x, y, w, h, kind } = o;
      if (x === 0 && y === 0 && w === 1440 && h === 900)
        return move(o, 0, 0, 480, 180);
      if (panel === 'qr' || panel === 'remove') return move(o, 240, 90);
      if (panel === 'appearance')
        return move(o, screen === 'login' ? 480 : 385, 2);
      if (panel === 'detail') {
        if (x === 981 && y === 0 && h === 900) return move(o, 480, 0, 0, 180);
        return move(o, 480, y >= 817 ? 180 : y >= 670 ? 52 : 0);
      }
      if (panel === 'more') return move(o, 424, accountY(menuY) - menuY + 3);
      if (screen === 'login') {
        if (y < 72) {
          if (w === 1440) return move(o, 0, 0, 480);
          return move(o, x > 1000 ? 480 : 12, 0);
        }
        if (x >= 820 && y < 800) return move(o, 354, 90);
        if (x === 36 && y === 108 && w === 710)
          return move(o, 12, 18, 196, 126);
        if (w === 2 && h === 2 && y >= 397 && y <= 727) {
          return move(
            o,
            18 + ((x - 65) * 162) / 630,
            72 + ((y - 397) * 58) / 330,
          );
        }
        if (y >= 747 && y < 800) return move(o, 30, 143, w === 624 ? 160 : 0);
        if (y >= 840) return move(o, 12, 160);
        if (y >= 450) return move(o, 104, 96);
        return {
          ...move(o, 30, 36, kind === 't' ? 85 : 0),
          ...(o.size === 43 ? { size: 49 } : {}),
        };
      }
      if (x < 224) {
        if (x === 0 && y === 0 && w === 224) return move(o, 0, 0, 32, 180);
        if (x === 223 && y === 0) return move(o, 32, 0, 0, 180);
        if (x === 0 && w >= 223) return move(o, 0, y >= 830 ? 180 : 0, 32);
        if (x === 14 && w === 195) return move(o, 0, 0, 32);
        return move(o, 4, y >= 830 ? 180 : 0);
      }
      if (y < 72) {
        if (x === 224 && w === 1216) return move(o, 32, 0, 448);
        return move(o, x >= 1100 ? 480 : 32, 0);
      }
      if (stateToast(o)) return move(o, 240, 13);
      if (y < 191) return move(o, x >= 1100 ? 480 : 32, 14);
      if (y < 331) {
        const j = Math.floor((x - 256) / 292);
        const offset = x - 256 - 292 * j;
        if (w === 276 && h === 119) return move(o, 32 + j * 112, 36, 112, 22);
        return move(
          o,
          32 + j * 112 + (offset >= 215 ? 112 : 0),
          44 + Math.max(0, Math.floor((y - 209) / 25)) * 3,
          kind === 't' ? 85 : 0,
        );
      }
      if (y === 331 && w === 1152 && h === 508)
        return move(o, 32, 58, 448, 101);
      if (w >= 1150 && x < 260 && y < 839) {
        return move(
          o,
          32,
          accountY(y) - y,
          448,
          h > 4 ? accountY(y + h) - accountY(y) - h : 0,
        );
      }
      if (y < 413) return move(o, x >= 890 ? 480 : 32, accountY(y) - y);
      if (y >= 765) return move(o, x >= 1230 ? 480 : 32, accountY(y) - y);
      if (
        (y === 481 && w === 44) ||
        (y >= 481 &&
          y <= 645 &&
          ((kind === 'i' && x === 822) ||
            x === 526 ||
            x === 752 ||
            (kind === 't' && x === 752)))
      )
        return move(o, 240, accountY(y) - y);
      const dx =
        x >= 1290
          ? 449
          : x >= 1160
            ? 400
            : x >= 940
              ? 302
              : x >= 765
                ? 219
                : x >= 505
                  ? 127
                  : 32;
      const yy = accountY(y + h / 2) - h / 2;
      return move(o, dx, yy - y);
    });
  }

  function stateToast(o) {
    return o.y >= 82 && o.y <= 94 && o.x >= 548 && o.x <= 590;
  }

  return { desktop, width: desktopWidth, height: desktopHeight };
})();
