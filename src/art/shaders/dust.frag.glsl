uniform float uExposure;
varying vec4 vColor;

void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float alpha = vColor.a * (1.0 - smoothstep(0.35, 1.0, d));
  gl_FragColor = vec4(vColor.rgb * uExposure, 1.0);
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb * alpha, alpha * 0.55); // mi-couvrant, mi-lumineux
}
