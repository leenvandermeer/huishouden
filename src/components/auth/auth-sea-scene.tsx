"use client";

import { useEffect, useRef } from "react";

const SKY_VERTEX = /* glsl */ `
  varying vec3 vDirection;
  void main() {
    vDirection = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAGMENT = /* glsl */ `
  uniform vec3 uMoon;
  varying vec3 vDirection;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  void main() {
    vec3 dir = normalize(vDirection);
    float height = clamp(dir.y, 0.0, 1.0);
    vec3 horizon = vec3(0.165, 0.212, 0.31);
    vec3 zenith = vec3(0.027, 0.035, 0.043);
    vec3 color = mix(horizon, zenith, pow(height, 0.45));

    float moonDot = dot(dir, uMoon);
    color += vec3(0.48, 0.55, 0.68) * pow(max(moonDot, 0.0), 120.0) * 0.55;
    color += vec3(0.35, 0.42, 0.56) * pow(max(moonDot, 0.0), 12.0) * 0.12;
    color = mix(color, vec3(0.94, 0.95, 0.97), smoothstep(0.99965, 0.99978, moonDot));

    vec3 cell = floor(dir * 900.0);
    float star = step(0.9988, hash(cell)) * smoothstep(0.03, 0.3, dir.y);
    color += vec3(star) * (0.25 + 0.4 * hash(cell + 7.0));

    gl_FragColor = vec4(color, 1.0);
  }
`;

const SEA_VERTEX = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorld;
  varying vec3 vNormal;

  // Directional waves: (direction.x, direction.y, wavelength, amplitude)
  const vec4 WAVES[5] = vec4[5](
    vec4(0.9, 0.42, 26.0, 0.32),
    vec4(-0.55, 0.83, 15.0, 0.18),
    vec4(0.25, 0.97, 9.0, 0.09),
    vec4(-0.8, 0.6, 5.5, 0.05),
    vec4(0.6, -0.8, 3.2, 0.025)
  );

  void main() {
    vec3 p = position;
    vec2 slope = vec2(0.0);
    for (int i = 0; i < 5; i++) {
      vec2 d = normalize(WAVES[i].xy);
      float k = 6.2831853 / WAVES[i].z;
      float speed = sqrt(9.8 / k);
      float phase = k * dot(d, p.xz) - speed * uTime * 0.55;
      p.y += WAVES[i].w * sin(phase);
      slope += d * WAVES[i].w * k * cos(phase);
    }
    vNormal = normalize(vec3(-slope.x, 1.0, -slope.y));
    vec4 world = modelMatrix * vec4(p, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const SEA_FRAGMENT = /* glsl */ `
  uniform vec3 uMoon;
  uniform vec3 uCamera;
  varying vec3 vWorld;
  varying vec3 vNormal;

  void main() {
    vec3 normal = normalize(vNormal);
    vec3 view = normalize(uCamera - vWorld);
    vec3 reflected = reflect(-view, normal);

    float fresnel = pow(1.0 - max(dot(normal, view), 0.0), 4.0);
    vec3 deep = vec3(0.016, 0.022, 0.03);
    vec3 skyTone = vec3(0.13, 0.17, 0.25);
    vec3 color = mix(deep, skyTone, fresnel * 0.85);

    // The moon path glitters on the distant water and calms down toward the viewer.
    float distance = length(vWorld.xz - uCamera.xz);
    float calm = mix(0.25, 1.0, smoothstep(8.0, 70.0, distance));
    float sparkle = max(dot(reflected, uMoon), 0.0);
    color += vec3(0.93, 0.94, 0.97) * pow(sparkle, 900.0) * 1.5 * calm;
    color += vec3(0.55, 0.62, 0.76) * pow(sparkle, 60.0) * 0.14 * calm;

    float haze = smoothstep(60.0, 230.0, distance);
    color = mix(color, vec3(0.165, 0.212, 0.31), haze * 0.85);

    gl_FragColor = vec4(color, 1.0);
  }
`;

/**
 * Animated night sea behind the sign-in card. Loads three.js only on this screen,
 * keeps the static SVG artwork as fallback, and shows a still frame when the
 * viewer prefers reduced motion.
 */
export function AuthSeaScene() {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let disposed = false;
    let cleanup = () => {};

    void import("three").then((THREE) => {
      if (disposed) return;
      let renderer: InstanceType<typeof THREE.WebGLRenderer>;
      try {
        renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "low-power" });
      } catch {
        return; // No WebGL: the SVG artwork stays visible.
      }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1000);
      camera.position.set(0, 4.2, 0);
      camera.lookAt(0, 6.5, -100);

      // Left of centre, so the moon path runs between the wordmark and the sign-in card.
      const moon = new THREE.Vector3(-0.07, 0.22, -1).normalize();

      const sky = new THREE.Mesh(
        new THREE.SphereGeometry(500, 48, 24),
        new THREE.ShaderMaterial({ vertexShader: SKY_VERTEX, fragmentShader: SKY_FRAGMENT, uniforms: { uMoon: { value: moon } }, side: THREE.BackSide, depthWrite: false }),
      );
      scene.add(sky);

      const seaUniforms = { uTime: { value: 0 }, uMoon: { value: moon }, uCamera: { value: camera.position } };
      const seaGeometry = new THREE.PlaneGeometry(520, 520, 260, 260);
      seaGeometry.rotateX(-Math.PI / 2);
      seaGeometry.translate(0, 0, -200);
      const sea = new THREE.Mesh(seaGeometry, new THREE.ShaderMaterial({ vertexShader: SEA_VERTEX, fragmentShader: SEA_FRAGMENT, uniforms: seaUniforms }));
      scene.add(sea);

      const resize = () => {
        const { clientWidth, clientHeight } = container;
        renderer.setSize(clientWidth, clientHeight, false);
        camera.aspect = clientWidth / Math.max(clientHeight, 1);
        // Keep the moon in frame on narrow (portrait) screens.
        camera.fov = camera.aspect < 1 ? 70 : 50;
        camera.updateProjectionMatrix();
      };
      resize();
      const observer = new ResizeObserver(resize);
      observer.observe(container);

      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const start = performance.now();
      let frame = 0;
      const render = () => {
        seaUniforms.uTime.value = still ? 12 : (performance.now() - start) / 1000 + 12;
        renderer.render(scene, camera);
        if (!container.dataset.ready) container.dataset.ready = "true";
        if (!still && !document.hidden) frame = requestAnimationFrame(render);
      };
      const onVisibility = () => {
        cancelAnimationFrame(frame);
        if (!document.hidden) render();
      };
      document.addEventListener("visibilitychange", onVisibility);
      render();

      cleanup = () => {
        cancelAnimationFrame(frame);
        document.removeEventListener("visibilitychange", onVisibility);
        observer.disconnect();
        seaGeometry.dispose();
        sea.material.dispose();
        sky.geometry.dispose();
        sky.material.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      };
    });

    return () => {
      disposed = true;
      cleanup();
    };
  }, []);

  return <div ref={containerRef} className="auth-sea" aria-hidden="true" />;
}
