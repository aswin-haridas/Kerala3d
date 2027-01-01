import * as THREE from 'three';

const LIT_SHADERS = ['standard', 'physical', 'lambert', 'phong', 'toon'];
// A dry, solid surface leaves 1 plus its share of direct light in the alpha channel. Below that, alpha is 1 minus the gloss of a wet road.
const KEEP_SUN_SHARE = `#include <opaque_fragment>
  #ifdef OPAQUE
    if (gl_FragColor.a > 0.98) {
      const vec3 BRIGHTNESS = vec3(0.2126, 0.7152, 0.0722);
      float direct = dot(reflectedLight.directDiffuse + reflectedLight.directSpecular + totalEmissiveRadiance, BRIGHTNESS);
      float ambient = dot(reflectedLight.indirectDiffuse + reflectedLight.indirectSpecular, BRIGHTNESS);
      gl_FragColor.a = 1.0 + clamp(direct / max(direct + ambient, 1e-5), 0.0, 1.0);
    }
  #endif`;

/** For see-through layers on the ground: blends the colour and keeps the share of the ground below. */
export const KEEP_SHARE_BELOW = {
  blending: THREE.CustomBlending,
  blendSrc: THREE.SrcAlphaFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
};

/** Lets the last pass darken sky light alone, because sunlight already has its own shadows. */
export function keepSunShare() {
  for (const name of LIT_SHADERS) {
    const shader = THREE.ShaderLib[name];
    if (shader.fragmentShader.includes(KEEP_SUN_SHARE)) continue;
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', KEEP_SUN_SHARE);
  }
}
