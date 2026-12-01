import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { dressFigure, dressUniforms } from "./figureDress";
import { cityFigureFor } from "../../../registry/cityFigures";

describe("figureDress", () => {
  it("dresses Andre Thompson from his avatar record: bald, grey goatee, dark moustache, charcoal henley", () => {
    const f = cityFigureFor("benjaire-ops-monitor")!;
    const u = dressUniforms(f);
    expect(u.uBald.value).toBe(1);
    expect(u.uBeardKind.value).toBe(3);
    expect(u.uGlassesOn.value).toBe(0);
    const hex = (k: string) => `#${(u[k].value as THREE.Color).getHexString()}`;
    expect(hex("uSkin")).toBe(f.skin);
    expect(hex("uBeard")).toBe(f.facialHair!.color);
    expect(hex("uMoustache")).toBe(f.facialHair!.moustache);
    expect(hex("uTop")).toBe(f.top);
    expect(hex("uTrousers")).toBe(f.trousers);
  });

  it("keeps glasses and hair for agents who have them", () => {
    const u = dressUniforms(cityFigureFor("site-builder")!);
    expect(u.uBald.value).toBe(0);
    expect(u.uGlassesOn.value).toBe(1);
    expect(u.uBeardKind.value).toBe(0);
  });

  it("patches every mesh's own material and shares one shader program", () => {
    const base = new THREE.MeshStandardMaterial();
    const root = new THREE.Group();
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), base), new THREE.Mesh(new THREE.BoxGeometry(), base));
    dressFigure(root, cityFigureFor("benjaire-ops-monitor")!);
    const mats = root.children.map((c) => (c as THREE.Mesh).material as THREE.MeshStandardMaterial);
    expect(mats[0]).not.toBe(base);
    expect(mats[0].customProgramCacheKey()).toBe(mats[1].customProgramCacheKey());
    const sh = { uniforms: {}, vertexShader: "void main(){\n#include <begin_vertex>\n}", fragmentShader: "void main(){\n#include <map_fragment>\n}" } as unknown as THREE.WebGLProgramParametersWithUniforms;
    mats[0].onBeforeCompile(sh, undefined as unknown as THREE.WebGLRenderer);
    expect(sh.vertexShader).toContain("vBind = position;");
    expect(sh.fragmentShader).toContain("uniform vec3 uSkin;");
    expect(sh.fragmentShader).toContain("uniform float uBald;");
    expect(Object.keys(sh.uniforms)).toContain("uMoustache");
  });
});
