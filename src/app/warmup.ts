import { type Camera, type Object3D, type Scene, type WebGLRenderer, Vector4 } from 'three';

/** Reuse Three's async compilation, then upload every cached mesh before driving. */
export async function prepareGraphics(
  renderer: Pick<WebGLRenderer, 'compileAsync' | 'getViewport' | 'setViewport' | 'render'>,
  scene: Scene,
  camera: Camera,
) {
  await renderer.compileAsync(scene, camera);
  const viewport = renderer.getViewport(new Vector4());
  const objects: { object: Object3D; visible: boolean; frustumCulled: boolean }[] = [];
  scene.traverse((object) => {
    objects.push({ object, visible: object.visible, frustumCulled: object.frustumCulled });
    object.visible = true;
    object.frustumCulled = false;
  });
  try {
    // Use the real canvas output format; an offscreen target selects different shaders.
    renderer.setViewport(new Vector4(0, 0, 1, 1));
    renderer.render(scene, camera);
  } finally {
    for (const { object, visible, frustumCulled } of objects) {
      object.visible = visible;
      object.frustumCulled = frustumCulled;
    }
    renderer.setViewport(viewport);
  }
}
