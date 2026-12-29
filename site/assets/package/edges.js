// Does a drawing end in one flat colour on its top and sides? Then a stage of that colour can carry on where the drawing
// stops, and the avatar stands on it with no box around it. The build asks the same of each package's picture.
const N = 48;
const g = Object.assign(document.createElement('canvas'), { width: N, height: N }).getContext('2d', { willReadFrequently: true });

/** Takes an SVG's data: address. { colour, open }: the stage's colour, or null if the drawing has none of its own; open if it needs no tile. */
export async function edges(url) {
  const [head, body] = [url.slice(0, url.indexOf(',') + 1), decodeURIComponent(url.slice(url.indexOf(',') + 1))];
  const img = new Image();
  img.src = head + encodeURIComponent(/^<svg[^>]*\swidth=/.test(body) ? body : body.replace(/^<svg /, `<svg width="${N}" height="${N}" `)); // Firefox draws no canvas image without a size
  await img.decode();
  g.clearRect(0, 0, N, N);
  g.drawImage(img, 0, 0, N, N);
  const d = g.getImageData(0, 0, N, N).data;
  const at = (x, y) => d.subarray((y * N + x) * 4, (y * N + x) * 4 + 4);
  const first = at(1, 1);
  const same = (p) => first.every((v, k) => Math.abs(v - p[k]) <= 10);
  let open = true;
  for (let i = 1; i < N - 1 && open; i++) open = [at(i, 1), at(1, i), at(N - 2, i)].every(same);
  return { colour: first[3] < 200 ? null : `#${[...first.subarray(0, 3)].map((v) => v.toString(16).padStart(2, '0')).join('')}`, open };
}
