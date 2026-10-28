import type { Material } from 'three';

/** CSM installs its own hook; retain the material's deformation after that installation. */
export function composeShaderHooks(
  ...hooks: Material['onBeforeCompile'][]
): Material['onBeforeCompile'] {
  return function (this: Material, shader, renderer) {
    for (const hook of hooks) hook.call(this, shader, renderer);
  };
}
