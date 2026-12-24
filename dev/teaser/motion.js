/* global document, Image, window */
/* Every visible property derives from the requested time; no running animations. */
const get = (id) => document.getElementById(id);
const clamp = (x) => Math.max(0, Math.min(1, x));
const ease = (x) => 1 - (1 - clamp(x)) ** 3;
const mix = (a, b, p) => a + (b - a) * p;
const scenes = [
  {
    a: 0,
    b: 3,
    title: 'one place for the work.',
    sub: 'todos. humans. agents.',
    file: 'table-expanded',
    box: [65, 218, 1150, 435],
    from: [0.78, 0, -100],
    to: [0.8, 0, -107],
  },
  {
    a: 3,
    b: 9,
    title: 'todos. with context.',
    sub: 'projects → subtasks → next actions',
    file: 'table-expanded',
    box: [120, 218, 1040, 425],
    from: [0.72, -5, -82],
    to: [1.19, -42, -170],
  },
  {
    a: 9,
    b: 15,
    title: 'humans. and agents.',
    sub: 'shared tasks. visible relationships.',
    file: 'graph',
    box: [55, 215, 1170, 445],
    from: [0.7, 12, -160],
    to: [0.72, 2, -169],
  },
  {
    a: 15,
    b: 21,
    title: 'see where the time goes.',
    sub: 'one task. a real 35-minute session.',
    file: 'time',
    box: [605, 250, 620, 310],
    from: [1, -970, -690],
    to: [1, -970, -690],
    side: true,
  },
  {
    a: 21,
    b: 27,
    title: 'everything has a next action.',
    sub: 'next. blocked. done.',
    file: 'table-expanded',
    box: [72, 226, 1136, 420],
    from: [0.85, -10, -152],
    to: [1.03, -15, -200],
  },
];
const cache = {};
for (const file of ['table-expanded', 'graph', 'time', 'detail']) {
  cache[file] = new Image();
  cache[file].src = `runtime/screens/${file}.png`;
}
function background(t) {
  let lines = '';
  const chars = ' .:;+=x#';
  for (let y = 0; y < 41; y++) {
    for (let x = 0; x < 110; x++) {
      const d = Math.exp(
        -(
          (x - 67 - 12 * Math.sin(t * 0.17)) ** 2 / 470 +
          (y - 20 - 5 * Math.cos(t * 0.23)) ** 2 / 120
        ),
      );
      lines +=
        chars[Math.floor(clamp(d * (0.65 + 0.3 * Math.sin(x * 0.4 + y * 0.7 - t * 0.3))) * 7)];
    }
    lines += '\n';
  }
  get('ascii').textContent = lines;
}
function captionPositions(side) {
  get('caption').style.width = side ? '470px' : '1180px';
  get('caption').style.top = side ? '255px' : '95px';
  get('sub').style.top = side ? '363px' : '151px';
  get('sub').style.width = side ? '430px' : '1150px';
}
window.render = function (t) {
  background(t);
  const ending = t >= 32;
  for (const id of ['brand', 'index', 'caption', 'sub', 'screen', 'tag'])
    get(id).style.display = ending ? 'none' : 'block';
  get('end').style.display = ending ? 'flex' : 'none';
  get('end').style.opacity = ease((t - 32) / 0.5);
  get('end').style.transform = `translateY(${12 * (1 - ease((t - 32) / 0.6))}px)`;
  get('line').style.width = `${1280 * clamp(t / 38)}px`;
  if (ending) return;
  if (t >= 31.5) {
    for (const id of ['caption', 'sub', 'screen', 'tag']) get(id).style.display = 'none';
    return;
  }
  let s = scenes.find((scene) => t >= scene.a && t < scene.b);
  if (!s) {
    const n = Math.floor((t - 27) / 0.75);
    s = {
      ...scenes[[0, 2, 3, 4, 2, 0][n]],
      a: 27 + n * 0.75,
      b: 27.75 + n * 0.75,
      title: [
        'shared memory.',
        'connected work.',
        'time, accounted for.',
        'next actions.',
        'humans + agents.',
        'less overhead.',
      ][n],
    };
  }
  const local = t - s.a;
  const p = ease((local - 0.65) / Math.max(1, s.b - s.a - 2.2));
  const [x, y, w, h] = s.box;
  get('caption').textContent = s.title;
  captionPositions(s.side);
  get('sub').textContent = s.sub;

  get('index').textContent = `${String(Math.min(6, Math.floor(t / 6) + 1)).padStart(2, '0')} / 06`;
  get('screen').style.cssText =
    `left:${x}px;top:${y}px;width:${w}px;height:${h}px;transform:translateY(${18 * (1 - ease(local / 0.4))}px)`;
  const z = mix(s.from[0], s.to[0], p);
  get('shot').src = cache[s.file].src;
  get('shot').style.cssText =
    `width:${1600 * z}px;height:${1000 * z}px;left:${mix(s.from[1], s.to[1], p)}px;top:${mix(s.from[2], s.to[2], p)}px`;
};
window.render(0);
