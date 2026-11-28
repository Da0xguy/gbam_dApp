"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  createCoinVisualConfigs,
  createContactShadowTexture,
  type CoinVisualConfig,
} from "./coinTextures";
import { createWordLayout, sampleWordCoinTargets } from "./letterPaths";

interface GbamCoinsStageProps {
  progressRef: React.MutableRefObject<number>;
  reducedMotion: boolean;
  darkMode: boolean;
}

interface CoinAgent {
  kindIndex: number;
  startX: number;
  startY: number;
  startZ: number;
  endX: number;
  endY: number;
  endZ: number;
  orbitRadius: number;
  orbitAngle: number;
  orbitY: number;
  orbitZ: number;
  orbitSpeed: number;
  spinSpeedX: number;
  spinSpeedY: number;
  spinPhase: number;
  baseScale: number;
  isHaloAccent: boolean;
}

const COIN_PER_TYPE = 24;
const TOTAL_COINS = COIN_PER_TYPE * 4;

// Pre-allocated math objects outside animation loop (zero GC per frame)
const _dummy = new THREE.Object3D();
const _pos = new THREE.Vector3();

function createBoldLetterTexture(char: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.height = 256;
  let ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not create the animated wordmark");

  const fontFamily = window.getComputedStyle(document.body).fontFamily;
  ctx.font = `700 220px ${fontFamily}`;
  canvas.width = Math.ceil(ctx.measureText(char).width + 32);
  ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not create the animated wordmark");
  ctx.font = `700 220px ${fontFamily}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#ffffff";
  ctx.lineWidth = 7;
  ctx.lineJoin = "round";
  ctx.strokeStyle = "#ffffff";
  ctx.strokeText(char, canvas.width / 2, 210);
  ctx.fillText(char, canvas.width / 2, 210);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function clamp(v: number, a: number, b: number): number {
  return v < a ? a : v > b ? b : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function mulberry32(seed: number) {
  let t = seed >>> 0;
  return function () {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function GbamCoinsStage({
  progressRef,
  reducedMotion,
  darkMode,
}: GbamCoinsStageProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement("canvas");
        const gl = probe.getContext("webgl2") || probe.getContext("webgl");
        if (!gl) return true;
        const ext = gl.getExtension("WEBGL_debug_renderer_info");
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param) || "");
        gl.getExtension("WEBGL_lose_context")?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: false,
        powerPreference: "high-performance",
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = renderer.domElement;
    canvas.style.display = "block";
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    container.appendChild(canvas);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
    };
    canvas.addEventListener("webglcontextlost", onContextLost);
    canvas.addEventListener("webglcontextrestored", onContextRestored);

    const scene = new THREE.Scene();
    const bgHex = darkMode ? 0x09090d : 0xf3f1ec;
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.Fog(bgHex, 14, 34);

    // Mandatory studio environment map for metallic & beveled surfaces
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100);

    // 3-point warm/cool studio lighting
    const hemiLight = new THREE.HemisphereLight(0xeff4ff, 0xd8d1c5, 0.95);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff7ea, 2.2);
    keyLight.position.set(5.5, 7.5, 7.0);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.width = 1024;
      keyLight.shadow.mapSize.height = 1024;
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 24;
      keyLight.shadow.camera.left = -6;
      keyLight.shadow.camera.right = 6;
      keyLight.shadow.camera.top = 5;
      keyLight.shadow.camera.bottom = -5;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x9a7aff, 1.15);
    rimLight.position.set(-6.0, 3.5, -5.0);
    scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0xffffff, 0.65);
    fillLight.position.set(-4.5, -2.0, 5.5);
    scene.add(fillLight);

    // Root stage group lifted slightly above center so typography below stays unobstructed
    const stageGroup = new THREE.Group();
    scene.add(stageGroup);

    // Soft radial contact shadow plane beneath the sculpture
    const shadowTex = createContactShadowTexture();
    const shadowPlaneMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    const shadowPlaneGeo = new THREE.PlaneGeometry(7.2, 2.8);
    const shadowPlane = new THREE.Mesh(shadowPlaneGeo, shadowPlaneMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.set(0, -1.2, -0.2);
    stageGroup.add(shadowPlane);

    // Build the same lowercase gbam! wordmark at both ends of the coin transition
    const wordScale = 1.12;
    const startLayout = createWordLayout("gbam!", wordScale);
    const endLayout = createWordLayout("gbam!", wordScale);

    const startWordGroup = new THREE.Group();
    const endWordGroup = new THREE.Group();
    stageGroup.add(startWordGroup);
    stageGroup.add(endWordGroup);
    const wordmarkMaterials: THREE.MeshPhysicalMaterial[] = [];
    const wordmarkGeometries: THREE.PlaneGeometry[] = [];
    const wordmarkTextures: THREE.CanvasTexture[] = [];
    const letterColors = darkMode
      ? [0x86a9d4, 0xd6b574, 0x72b7a3, 0xad9ae0, 0xb8a7e4]
      : [0x3f638c, 0x9a762f, 0x267566, 0x5c4c91, 0x9382cf];

    const makeLetterGroup = (char: string, width: number, height: number, color: number) => {
      const group = new THREE.Group();
      if (char === "!") group.rotation.z = -0.16;
      const texture = createBoldLetterTexture(char);
      const geometry = new THREE.PlaneGeometry(width, height);
      wordmarkTextures.push(texture);
      wordmarkGeometries.push(geometry);

      // Layer the same bold glyph to retain the dimensional look of the wordmark.
      for (let layer = 0; layer < 5; layer++) {
        const shade = layer === 4
          ? color
          : new THREE.Color(color).multiplyScalar(darkMode ? 0.82 : 0.62).getHex();
        const material = new THREE.MeshPhysicalMaterial({
          color: shade,
          map: texture,
          transparent: true,
          opacity: darkMode
            ? layer === 4 ? 0.24 : 0.045
            : layer === 4 ? 0.11 : 0.025,
          alphaTest: 0.025,
          metalness: 0.5,
          roughness: 0.23,
          clearcoat: 0.65,
          emissive: darkMode ? shade : 0x000000,
          emissiveIntensity: darkMode ? 0.18 : 0,
          side: THREE.DoubleSide,
        });
        wordmarkMaterials.push(material);
        const face = new THREE.Mesh(geometry, material);
        face.position.z = layer * 0.025;
        group.add(face);
      }

      return group;
    };

    const startGlyphMeshes = startLayout.glyphs.map((g, idx) => {
      const mesh = makeLetterGroup(g.char, g.width, g.height, letterColors[idx] ?? 0x8052ff);
      mesh.position.set(g.centerX, g.centerY, 0);
      startWordGroup.add(mesh);
      return { mesh, baseX: g.centerX, baseY: g.centerY, char: g.char, index: idx };
    });

    const endGlyphMeshes = endLayout.glyphs.map((g, idx) => {
      const mesh = makeLetterGroup(g.char, g.width, g.height, letterColors[idx] ?? 0x8052ff);
      mesh.position.set(g.centerX, g.centerY, 0);
      endWordGroup.add(mesh);
      return { mesh, baseX: g.centerX, baseY: g.centerY, char: g.char, index: idx };
    });

    // Minted 3D Coins (4 instanced pools: USDC, USDG, cNGN, SOL)
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const coinConfigs: CoinVisualConfig[] = createCoinVisualConfigs(maxAniso);

    const coinRadius = 0.21;
    const coinThickness = 0.048;
    const coinGeo = new THREE.CylinderGeometry(
      coinRadius,
      coinRadius,
      coinThickness,
      36,
      1,
      false,
    );
    // Rotate so flat coin faces point along +Z/-Z when rotation = (0,0,0)
    coinGeo.rotateX(Math.PI / 2);

    const coinPools = coinConfigs.map((cfg) => {
      const rimMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(cfg.rimHex),
        metalness: 0.9,
        roughness: 0.2,
      });
      const faceMat = new THREE.MeshStandardMaterial({
        map: cfg.faceTexture,
        metalness: cfg.metalness,
        roughness: cfg.roughness,
      });
      const inst = new THREE.InstancedMesh(
        coinGeo,
        [rimMat, faceMat, faceMat],
        COIN_PER_TYPE,
      );
      inst.frustumCulled = false;
      inst.castShadow = !isSoftwareGl;
      inst.receiveShadow = !isSoftwareGl;
      stageGroup.add(inst);
      return { cfg, rimMat, faceMat, inst };
    });

    // Deterministic coin targets sampled directly from the lowercase gbam! silhouette
    const startTargets = sampleWordCoinTargets("gbam!", TOTAL_COINS, wordScale, 4211);
    const endTargets = sampleWordCoinTargets("gbam!", TOTAL_COINS, wordScale, 8923);

    const rng = mulberry32(202611);
    const agents: CoinAgent[] = [];

    for (let i = 0; i < TOTAL_COINS; i++) {
      const kindIndex = i % 4;
      const localSlot = Math.floor(i / 4);
      const isHaloAccent = localSlot < 2; // 2 coins per currency = 8 subtle halo coins

      const st = startTargets[i];
      const en = endTargets[(i * 7) % TOTAL_COINS];

      // Orbital ring distributed safely around the center text area
      const baseAngle = (i / TOTAL_COINS) * Math.PI * 2 + (rng() - 0.5) * 0.28;
      const radius = isHaloAccent ? 2.85 + rng() * 0.8 : 2.15 + rng() * 2.2;
      const orbitY = (rng() - 0.5) * 2.45;
      const orbitZ = (rng() - 0.5) * 2.2 - 0.3;

      agents.push({
        kindIndex,
        startX: st.x,
        startY: st.y,
        startZ: st.z,
        endX: en.x,
        endY: en.y,
        endZ: en.z,
        orbitRadius: radius,
        orbitAngle: baseAngle,
        orbitY,
        orbitZ,
        orbitSpeed: (rng() > 0.5 ? 1 : -1) * (1.2 + rng() * 1.4),
        spinSpeedX: (rng() - 0.5) * 4.5,
        spinSpeedY: (rng() - 0.5) * 6.0,
        spinPhase: rng() * Math.PI * 2,
        baseScale: isHaloAccent ? 0.92 : 0.72 + rng() * 0.42,
        isHaloAccent,
      });
    }

    // Camera responsive framing
    function updateCameraFraming() {
      const w = container?.clientWidth || window.innerWidth;
      const h = container?.clientHeight || window.innerHeight;
      const aspect = w / Math.max(h, 1);

      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));

      const fovRad = THREE.MathUtils.degToRad(camera.fov);
      const halfSpanNeeded = aspect < 0.75 ? 3.15 : 3.4;
      const computedDist = halfSpanNeeded / (Math.tan(fovRad / 2) * Math.max(aspect, 0.48));
      camera.position.set(0, 0.15, clamp(computedDist, 7.6, 17.5));
      camera.lookAt(0, -0.15, 0);

      // Keep the wordmark behind the centered hero copy.
      stageGroup.position.y = aspect < 0.8 ? 0.34 : 0.22;
      const groupScale = aspect < 0.7 ? 0.84 : 1.0;
      stageGroup.scale.setScalar(groupScale);
    }
    updateCameraFraming();
    window.addEventListener("resize", updateCameraFraming);

    // Subtle pointer tilt
    let pointerX = 0;
    let pointerY = 0;
    let smoothPointerX = 0;
    let smoothPointerY = 0;

    const onPointerMove = (e: PointerEvent) => {
      if (reducedMotion) return;
      pointerX = (e.clientX / Math.max(window.innerWidth, 1) - 0.5) * 2;
      pointerY = (e.clientY / Math.max(window.innerHeight, 1) - 0.5) * 2;
    };
    window.addEventListener("pointermove", onPointerMove, { passive: true });

    // Pre-compile shaders on hardware GPU
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let smoothedProgress = progressRef.current;
    let lastTime = performance.now();
    let elapsed = 0;
    let frameId = 0;
    let disposed = false;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== "function") {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function updateScene(p: number, dt: number) {
      if (!reducedMotion) {
        elapsed += dt;
      }

      smoothPointerX = THREE.MathUtils.damp(smoothPointerX, pointerX, 4.5, dt);
      smoothPointerY = THREE.MathUtils.damp(smoothPointerY, pointerY, 4.5, dt);

      // Phase curves across scroll progress p in [0, 1]
      // 0.00 -> 0.14 : Solid GBAM!!! intact
      // 0.14 -> 0.36 : GBAM!!! fractures & bursts into USDC/USDG/cNGN/SOL coins
      // 0.36 -> 0.64 : Coins orbit across space while features explain gbam
      // 0.64 -> 0.88 : Coins fly back into GBAM!! letter mosaic & fuse solid
      // 0.88 -> 1.00 : Solid GBAM!! intact with subtle orbiting coin halo
      const splitBurst = smoothstep(0.13, 0.38, p);
      const rejoinPull = smoothstep(0.62, 0.88, p);
      const orbitMix = splitBurst * (1 - rejoinPull);

      // Start word ("GBAM!!!") fades/scales out during 0.13 -> 0.28
      const startWordFade = 1 - smoothstep(0.13, 0.28, p);
      startWordGroup.visible = startWordFade > 0.01;
      if (startWordGroup.visible) {
        const crackSpread = smoothstep(0.12, 0.28, p);
        for (let i = 0; i < startGlyphMeshes.length; i++) {
          const item = startGlyphMeshes[i];
          const dir = i - 3; // center out from middle M
          item.mesh.position.set(
            item.baseX + dir * crackSpread * 0.42,
            item.baseY + Math.sin(i * 1.9) * crackSpread * 0.28,
            crackSpread * (i % 2 === 0 ? 0.35 : -0.35),
          );
          item.mesh.rotation.set(
            crackSpread * 0.28 * (i % 2 === 0 ? 1 : -1),
            crackSpread * 0.34 * dir * 0.25,
            crackSpread * 0.16 * dir,
          );
          item.mesh.scale.setScalar(Math.max(0.001, startWordFade));
        }
        startWordGroup.rotation.y =
          Math.sin(elapsed * 0.65) * 0.06 + smoothPointerX * 0.12;
        startWordGroup.rotation.x =
          Math.cos(elapsed * 0.5) * 0.03 + smoothPointerY * 0.08;
      }

      // End word ("GBAM!!") solidifies as coins snap back in (0.81 -> 0.92)
      const endWordReveal = smoothstep(0.81, 0.92, p);
      endWordGroup.visible = endWordReveal > 0.01;
      if (endWordGroup.visible) {
        const settle = 1 - endWordReveal;
        for (let i = 0; i < endGlyphMeshes.length; i++) {
          const item = endGlyphMeshes[i];
          const dir = i - 2.5;
          item.mesh.position.set(
            item.baseX + dir * settle * 0.26,
            item.baseY + Math.cos(i * 2.1) * settle * 0.16,
            -settle * 0.25,
          );
          item.mesh.rotation.set(0, settle * 0.22 * dir, 0);
          item.mesh.scale.setScalar(Math.max(0.001, 0.55 + endWordReveal * 0.45));
        }
        endWordGroup.rotation.y =
          Math.sin(elapsed * 0.65) * 0.06 + smoothPointerX * 0.12;
        endWordGroup.rotation.x =
          Math.cos(elapsed * 0.5) * 0.03 + smoothPointerY * 0.08;
      }

      // Contact shadow scales dynamically with state
      const solidPresence = Math.max(startWordFade, endWordReveal);
      shadowPlaneMat.opacity = 0.18 + solidPresence * 0.34;
      shadowPlane.scale.set(
        0.85 + orbitMix * 0.35,
        1 + orbitMix * 0.2,
        1,
      );

      // Update each coin in the 4 InstancedMesh pools
      const counters = [0, 0, 0, 0];

      // How strongly coins show up:
      // - During 0.00..0.13: body coins stay hidden inside letters, 8 halo coins softly orbit
      // - During 0.13..0.85: all 96 coins visible (erupting -> orbiting -> assembling GBAM!!)
      // - During 0.85..0.94: interior mosaic coins tuck smoothly into solid GBAM!!
      const bodyAppear = smoothstep(0.11, 0.21, p);
      const bodyTuckIntoEnd = 1 - smoothstep(0.84, 0.93, p);
      const bodyCoinScale = bodyAppear * bodyTuckIntoEnd;

      // Coin mosaic convergence lock factor (peaks right at 0.78..0.87 when coins form GBAM!! before solid shell takes over)
      const endLock = smoothstep(0.68, 0.85, p);

      for (let i = 0; i < TOTAL_COINS; i++) {
        const a = agents[i];
        const instanceIdx = counters[a.kindIndex]++;

        // Blend anchor between start ("GBAM!!!") and end ("GBAM!!")
        const anchorX = THREE.MathUtils.lerp(a.startX, a.endX, endLock);
        const anchorY = THREE.MathUtils.lerp(a.startY, a.endY, endLock);
        const anchorZ = THREE.MathUtils.lerp(a.startZ, a.endZ, endLock);

        // Curved orbital position
        const dynamicAngle =
          a.orbitAngle + p * Math.PI * 2.1 * a.orbitSpeed * 0.45 + elapsed * 0.18 * a.orbitSpeed;
        const ox = Math.cos(dynamicAngle) * a.orbitRadius;
        const oz = Math.sin(dynamicAngle) * (a.orbitRadius * 0.46) + a.orbitZ;
        const oy = a.orbitY + Math.sin(dynamicAngle * 1.4 + a.spinPhase) * 0.32;

        if (a.isHaloAccent) {
          // 8 hero accent coins orbit gently even at start & end, expanding outward during split
          const haloBoost = 1 + orbitMix * 0.42;
          const haloX = Math.cos(a.orbitAngle + elapsed * 0.28 + p * 4.5) * a.orbitRadius * haloBoost;
          const haloY = a.orbitY * 0.65 + Math.sin(elapsed * 0.7 + a.spinPhase) * 0.28;
          const haloZ = Math.sin(a.orbitAngle + elapsed * 0.28 + p * 4.5) * 1.25 - 0.35;

          _pos.set(
            THREE.MathUtils.lerp(haloX, ox, orbitMix * 0.5),
            THREE.MathUtils.lerp(haloY, oy, orbitMix * 0.5),
            THREE.MathUtils.lerp(haloZ, oz, orbitMix * 0.5),
          );
          _dummy.position.copy(_pos);
          _dummy.rotation.set(
            Math.sin(elapsed * 0.8 + a.spinPhase) * 0.45,
            elapsed * 0.9 + a.spinPhase + p * 5,
            Math.cos(elapsed * 0.6 + a.spinPhase) * 0.25,
          );
          _dummy.scale.setScalar(a.baseScale * (0.78 + orbitMix * 0.35));
        } else {
          // Body coins split from GBAM!!! -> orbit -> fly back to form GBAM!!
          const swirlLift = Math.sin(orbitMix * Math.PI) * 0.45;
          _pos.set(
            THREE.MathUtils.lerp(anchorX, ox, orbitMix),
            THREE.MathUtils.lerp(anchorY, oy, orbitMix) + swirlLift * Math.sin(a.spinPhase),
            THREE.MathUtils.lerp(anchorZ, oz, orbitMix),
          );
          _dummy.position.copy(_pos);

          // As coins lock back onto GBAM!!, align faces cleanly forward so coin mosaic reads sharply
          const spinAmt = orbitMix;
          _dummy.rotation.set(
            (elapsed * a.spinSpeedX * 0.4 + p * 12 * a.spinSpeedX * 0.25) * spinAmt,
            (elapsed * a.spinSpeedY * 0.4 + p * 14 * a.spinSpeedY * 0.25) * spinAmt,
            a.spinPhase * 0.2 * spinAmt,
          );
          _dummy.scale.setScalar(Math.max(0.0001, a.baseScale * bodyCoinScale));
        }

        _dummy.updateMatrix();
        coinPools[a.kindIndex].inst.setMatrixAt(instanceIdx, _dummy.matrix);
      }

      for (let k = 0; k < coinPools.length; k++) {
        coinPools[k].inst.instanceMatrix.needsUpdate = true;
      }
    }

    function tick() {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      const targetP = clamp(progressRef.current, 0, 1);
      smoothedProgress = reducedMotion
        ? targetP
        : THREE.MathUtils.damp(smoothedProgress, targetP, 6.8, dt);

      updateScene(smoothedProgress, dt);
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    // Draw immediately so the stage appears as soon as WebGL is ready.
    updateScene(progressRef.current, 0.016);
    renderer.render(scene, camera);

    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener("resize", updateCameraFraming);
      window.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);

      startLayout.glyphs.forEach((g) => g.geometry.dispose());
      endLayout.glyphs.forEach((g) => g.geometry.dispose());
      wordmarkGeometries.forEach((geometry) => geometry.dispose());
      wordmarkMaterials.forEach((material) => material.dispose());
      wordmarkTextures.forEach((texture) => texture.dispose());

      coinGeo.dispose();
      coinPools.forEach((p) => {
        p.rimMat.dispose();
        p.faceMat.dispose();
        p.cfg.faceTexture.dispose();
      });

      shadowPlaneGeo.dispose();
      shadowPlaneMat.dispose();
      shadowTex.dispose();
      envTarget.dispose();
      renderer.dispose();
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    };
  }, [darkMode, progressRef, reducedMotion]);

  if (webglFailed) {
    return (
      <div
        aria-hidden="true"
        className="fixed inset-0 z-0 flex items-start justify-center bg-canvas pt-28"
      >
        <div className="flex flex-col items-center gap-4 px-6 text-center">
          <span
            style={{ fontFamily: '"PP Neue Montreal", PPNeueMontreal, var(--font-sans)' }}
            className="text-[clamp(72px,24vw,300px)] font-bold leading-none tracking-[-0.07em] text-ink"
          >
            gbam!
          </span>
          <div className="flex items-center gap-3 text-xs font-medium text-ink/70">
            <span>USDC</span>
            <span>·</span>
            <span>USDG</span>
            <span>·</span>
            <span>cNGN (₦)</span>
            <span>·</span>
            <span>SOL</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-0 overflow-hidden bg-canvas pointer-events-none">
      <div ref={mountRef} className="w-full h-full" />

      {/* Subtle warm editorial wash & grain keeping lower text high-contrast */}
      <div
        aria-hidden="true"
        className="landing-veil pointer-events-none absolute inset-0"
      />
      <div
        aria-hidden="true"
        className="landing-grain pointer-events-none absolute -inset-1/2 opacity-[0.09] mix-blend-multiply dark:mix-blend-screen dark:opacity-[0.05]"
      />

      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-canvas/95 text-sm text-ink">
          Restoring 3D stage…
        </div>
      )}
    </div>
  );
}
