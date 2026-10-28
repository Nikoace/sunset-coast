import { describe, expect, it } from 'vitest';
import {
  BoxGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  Vector3,
} from 'three';
import { SunShadows, enableObjectShadows, GroundContacts } from '../src/world/shadows';

describe('scene shadow integration', () => {
  it('preserves deformation and CSM uniforms through registration and reattachment', () => {
    const scene = new Scene();
    const shadows = new SunShadows(new PerspectiveCamera(), scene);
    const material = new MeshStandardMaterial();
    material.onBeforeCompile = (shader) => {
      shader.vertexShader += '\n// water deformation';
    };
    const root = new Mesh(new BoxGeometry(), material);
    const shader = { uniforms: {}, vertexShader: '' } as Parameters<
      typeof material.onBeforeCompile
    >[0];
    shadows.register(root);
    shadows.attach(new Scene());
    shadows.register(root);
    material.onBeforeCompile(shader, {} as Parameters<typeof material.onBeforeCompile>[1]);
    expect(shader.uniforms).toHaveProperty('CSM_cascades');
    expect(shader.vertexShader).toBe('\n// water deformation');
  });
  it('registers existing and late-created lit materials without touching custom shaders', () => {
    const scene = new Scene(),
      shadows = new SunShadows(new PerspectiveCamera(57, 1.6, 0.1, 10000), scene);
    const first = new MeshStandardMaterial(),
      late = new MeshStandardMaterial(),
      custom = new ShaderMaterial();
    const root = new Group();
    root.add(new Mesh(new BoxGeometry(), first));
    shadows.register(root);
    root.add(new Mesh(new BoxGeometry(), late), new Mesh(new BoxGeometry(), custom));
    shadows.register(root);
    expect(shadows.csm.shaders.has(first)).toBe(true);
    expect(shadows.csm.shaders.has(late)).toBe(true);
    expect(shadows.csm.shaders.has(custom)).toBe(false);
  });
  it('refreshes cascade bounds after changing the viewport without reallocating lights', () => {
    const camera = new PerspectiveCamera(57, 1.6, 0.1, 10000),
      scene = new Scene(),
      shadows = new SunShadows(camera, scene);
    const first = shadows.csm.lights[0],
      width = first.shadow.camera.right - first.shadow.camera.left;
    camera.aspect = 0.5;
    camera.updateProjectionMatrix();
    shadows.resize();
    expect(shadows.csm.lights[0]).toBe(first);
    expect(first.shadow.camera.right - first.shadow.camera.left).not.toBeCloseTo(width);
    expect(shadows.csm.fade).toBe(true);
  });
  it('adds complete opaque object shadows without making transparent steam cast a solid blob', () => {
    const root = new Group(),
      solid = new Mesh(new BoxGeometry(), new MeshStandardMaterial()),
      steam = new Mesh(
        new BoxGeometry(),
        new MeshBasicMaterial({ transparent: true, opacity: 0.2 }),
      );
    root.add(solid, steam);
    enableObjectShadows(root);
    expect(solid.castShadow && solid.receiveShadow).toBe(true);
    expect(steam.castShadow).toBe(false);
  });
  it('keeps contact shadow geometry stable across quality switches', () => {
    const contacts = new GroundContacts();
    contacts.add(new Vector3(3, 0.04, 4), 2, 3);
    const mesh = contacts.build(),
      geometry = mesh.geometry;
    contacts.quality('eco');
    const eco = contacts.strength;
    contacts.quality('standard');
    expect(contacts.strength).toBeLessThan(eco);
    expect(mesh.geometry).toBe(geometry);
    expect(mesh.count).toBe(1);
  });
});
