varying vec2 vPos; // repère de l'œuvre : demi-hauteur 1
varying vec3 vWorld;

void main() {
  vPos = position.xy;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
