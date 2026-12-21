// Passe 2 : pentes (x, y), hauteur et creux. On stocke les pentes plutôt que des normales :
// leur moyenne reste juste dans les mipmaps, donc le relief ne scintille pas de loin.
uniform sampler2D uHeight;
uniform float uTexel;
varying vec2 vUv;

float h(float x, float y) { return texture2D(uHeight, vUv + vec2(x, y) * uTexel).r; }

void main() {
  float dx = (2.0 * (h(1., 0.) - h(-1., 0.)) + h(1., 1.) - h(-1., 1.) + h(1., -1.) - h(-1., -1.)) / 8.0;
  float dy = (2.0 * (h(0., 1.) - h(0., -1.)) + h(1., 1.) - h(1., -1.) + h(-1., 1.) - h(-1., -1.)) / 8.0;
  float around = 0.0;
  for (int i = 0; i < 12; i++) {
    float a = float(i) * 2.39996, r = 3.0 + float(i);
    around += h(r * cos(a), r * sin(a));
  }
  float here = h(0., 0.);
  gl_FragColor = vec4(dx, dy, here, clamp(0.5 + 1.6 * (here - around / 12.0), 0.0, 1.0));
}
