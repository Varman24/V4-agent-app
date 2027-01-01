import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { ArrowRight, Upload, Volume2, VolumeX } from 'lucide-react';
import {
  getCustomWakeAudioName,
  setCustomWakeAudio,
  speakV4Greeting,
  stopWakeAudio,
  V4_GREETING,
} from '../services/voiceService';

interface ParticleRingIntroProps {
  onContinue: () => void;
}

const VERTEX_SHADER = `
  attribute float aSize;
  attribute vec3 aColor;
  attribute float aPhase;
  uniform float uTime;
  uniform float uWake;
  uniform float uPixelRatio;
  uniform float uReduced;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vColor = aColor;
    vec3 pos = position;

    float wave = sin(aPhase * 3.0 + uTime * 1.4) * 0.055;
    float pulse = sin(uTime * 2.2 - aPhase * 2.0) * 0.06 * uWake;
    float motionScale = (1.0 - uReduced * 0.85);
    pos += normalize(pos) * (wave + pulse) * motionScale;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float distScale = 240.0 / max(1.0, -mvPosition.z);
    gl_PointSize = clamp(aSize * distScale * uPixelRatio * (1.0 + uWake * 0.22), 1.5, 42.0);
    vAlpha = 0.72 + 0.28 * sin(uTime * 1.9 + aPhase * 5.0) * motionScale;
  }
`;

const FRAGMENT_SHADER = `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;
    float core = smoothstep(0.5, 0.05, d);
    float hot = smoothstep(0.24, 0.0, d);
    vec3 col = mix(vColor, vec3(1.0, 0.96, 0.92), hot * 0.55);
    gl_FragColor = vec4(col, core * core * vAlpha);
  }
`;

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function ParticleRingIntro({ onContinue }: ParticleRingIntroProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const wakeTargetRef = useRef(0);
  const mutedRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [woken, setWoken] = useState(false);
  const [muted, setMuted] = useState(false);
  const [audioLabel, setAudioLabel] = useState<string | null>(() => getCustomWakeAudioName());
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const listener = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', listener);
    return () => mq.removeEventListener('change', listener);
  }, []);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x06070a);

    const camera = new THREE.PerspectiveCamera(46, width / height, 0.1, 100);
    camera.position.set(0, 0.15, 7.6);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    const pixelRatio = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height);
    renderer.domElement.setAttribute('aria-label', 'Interactive 3D glowing V4 particle ring');
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    container.appendChild(renderer.domElement);

    // Palette: orange, red, violet, blue
    const cOrange = new THREE.Color('#FF7A18');
    const cRed = new THREE.Color('#EF3B4A');
    const cViolet = new THREE.Color('#8B5CF6');
    const cBlue = new THREE.Color('#3B82F6');
    const palette = [cOrange, cRed, cViolet, cBlue];
    const tmpColor = new THREE.Color();

    // Main multi-layered toroidal particle ring
    const ringCount = 2800;
    const dustCount = 420;
    const total = ringCount + dustCount;

    const positions = new Float32Array(total * 3);
    const colors = new Float32Array(total * 3);
    const sizes = new Float32Array(total);
    const phases = new Float32Array(total);

    // Deterministic pseudo-random helper so initial render is consistently gorgeous
    let seed = 42019;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < ringCount; i++) {
      const u = (i / ringCount) * Math.PI * 2 + (rand() - 0.5) * 0.08;
      const v = rand() * Math.PI * 2;
      const majorRadius = 2.25;
      // Tight glowing torus shell with soft scattered outer corona
      const isCorona = i % 5 === 0;
      const tubeRadius = isCorona ? 0.32 + rand() * 0.55 : 0.1 + rand() * 0.24;

      const r = majorRadius + Math.cos(v) * tubeRadius;
      positions[i * 3] = r * Math.cos(u);
      positions[i * 3 + 1] = r * Math.sin(u);
      positions[i * 3 + 2] = Math.sin(v) * tubeRadius * (isCorona ? 1.55 : 1.15);

      const t = ((u / (Math.PI * 2)) % 1 + 1) % 1;
      const scaled = t * palette.length;
      const idxA = Math.floor(scaled) % palette.length;
      const idxB = (idxA + 1) % palette.length;
      const frac = scaled - Math.floor(scaled);
      tmpColor.copy(palette[idxA]).lerp(palette[idxB], frac);
      // Slight brightness variance
      const boost = isCorona ? 0.72 + rand() * 0.25 : 0.92 + rand() * 0.22;
      colors[i * 3] = Math.min(1, tmpColor.r * boost);
      colors[i * 3 + 1] = Math.min(1, tmpColor.g * boost);
      colors[i * 3 + 2] = Math.min(1, tmpColor.b * boost);

      sizes[i] = isCorona ? 0.14 + rand() * 0.2 : 0.22 + rand() * 0.34;
      phases[i] = u;
    }

    // Outer orbital dust halo
    for (let j = 0; j < dustCount; j++) {
      const i = ringCount + j;
      const theta = rand() * Math.PI * 2;
      const rad = 2.95 + rand() * 1.9;
      positions[i * 3] = Math.cos(theta) * rad;
      positions[i * 3 + 1] = Math.sin(theta) * rad + (rand() - 0.5) * 0.8;
      positions[i * 3 + 2] = (rand() - 0.5) * 2.8;

      const c = palette[j % palette.length];
      colors[i * 3] = c.r * 0.65;
      colors[i * 3 + 1] = c.g * 0.65;
      colors[i * 3 + 2] = c.b * 0.65;
      sizes[i] = 0.09 + rand() * 0.16;
      phases[i] = theta;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uWake: { value: 0 },
        uPixelRatio: { value: pixelRatio },
        uReduced: { value: prefersReduced ? 1 : 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const ringGroup = new THREE.Group();
    const ringPoints = new THREE.Points(geometry, material);
    ringGroup.add(ringPoints);

    // Fine luminous inner spine ring of crisp particles for cohesive depth
    const spineCount = 480;
    const spinePos = new Float32Array(spineCount * 3);
    const spineCol = new Float32Array(spineCount * 3);
    const spineSize = new Float32Array(spineCount);
    const spinePhase = new Float32Array(spineCount);
    for (let i = 0; i < spineCount; i++) {
      const u = (i / spineCount) * Math.PI * 2;
      const r = 2.25 + (rand() - 0.5) * 0.04;
      spinePos[i * 3] = r * Math.cos(u);
      spinePos[i * 3 + 1] = r * Math.sin(u);
      spinePos[i * 3 + 2] = (rand() - 0.5) * 0.06;
      const scaled = ((u / (Math.PI * 2)) % 1) * palette.length;
      const idxA = Math.floor(scaled) % palette.length;
      const idxB = (idxA + 1) % palette.length;
      tmpColor.copy(palette[idxA]).lerp(palette[idxB], scaled - Math.floor(scaled));
      spineCol[i * 3] = Math.min(1, tmpColor.r * 1.1 + 0.25);
      spineCol[i * 3 + 1] = Math.min(1, tmpColor.g * 1.1 + 0.25);
      spineCol[i * 3 + 2] = Math.min(1, tmpColor.b * 1.1 + 0.25);
      spineSize[i] = 0.14 + rand() * 0.08;
      spinePhase[i] = u;
    }
    const innerGeo = new THREE.BufferGeometry();
    innerGeo.setAttribute('position', new THREE.BufferAttribute(spinePos, 3));
    innerGeo.setAttribute('aColor', new THREE.BufferAttribute(spineCol, 3));
    innerGeo.setAttribute('aSize', new THREE.BufferAttribute(spineSize, 1));
    innerGeo.setAttribute('aPhase', new THREE.BufferAttribute(spinePhase, 1));
    const innerPoints = new THREE.Points(innerGeo, material);
    ringGroup.add(innerPoints);

    // Slight heroic initial tilt
    ringGroup.rotation.x = 0.24;
    ringGroup.rotation.y = -0.18;
    scene.add(ringGroup);

    // Interactive pointer rotation with momentum
    let isDragging = false;
    let lastX = 0;
    let lastY = 0;
    let velX = 0;
    let velY = 0.0022;
    let wakeValue = 0;

    const onPointerDown = (e: PointerEvent) => {
      isDragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      renderer.domElement.setPointerCapture?.(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!isDragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      velY = dx * 0.0075;
      velX = dy * 0.0075;
      ringGroup.rotation.y += velY;
      ringGroup.rotation.x += velX;
    };

    const onPointerUp = (e: PointerEvent) => {
      isDragging = false;
      renderer.domElement.releasePointerCapture?.(e.pointerId);
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      const fitZ = w < 640 ? 9.4 : 7.6;
      camera.position.z = fitZ;
    };
    window.addEventListener('resize', onResize);
    onResize();

    let disposed = false;
    let frameId = 0;
    let lastTime = performance.now();
    let elapsed = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const status = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      elapsed += dt;

      wakeValue = THREE.MathUtils.damp(wakeValue, wakeTargetRef.current, 4.0, dt);
      material.uniforms.uTime.value = elapsed;
      material.uniforms.uWake.value = wakeValue;

      if (!isDragging) {
        const dragDecay = Math.exp(-3.4 * dt);
        velX *= dragDecay;
        velY *= dragDecay;

        const baseSpin = prefersReduced ? 0.0 : 0.16 + wakeValue * 0.28;
        ringGroup.rotation.y += velY + baseSpin * dt;
        ringGroup.rotation.x += velX;
        ringGroup.rotation.z += prefersReduced ? 0 : (0.08 + wakeValue * 0.16) * dt;
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      geometry.dispose();
      material.dispose();
      innerGeo.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      stopWakeAudio();
    };
  }, []);

  const handleWake = () => {
    setWoken(true);
    wakeTargetRef.current = 1;
    speakV4Greeting(mutedRef.current);
  };

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    mutedRef.current = next;
    if (next) stopWakeAudio();
  };

  const handleAudioUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    if (!file) return;
    const { name } = setCustomWakeAudio(file);
    setAudioLabel(name);
    if (woken && !mutedRef.current) {
      speakV4Greeting(false);
    }
  };

  return (
    <div
      className="relative min-h-screen w-full overflow-hidden bg-[#06070A] text-[#F1F3F9]"
      data-testid="opening-ring-screen"
      data-woken={woken ? 'true' : 'false'}
    >
      {/* Dedicated WebGL container (never share with React HUD overlays) */}
      <div ref={mountRef} className="absolute inset-0 z-0" />

      {/* Top bar controls (solid/rgba surface, zero backdrop-blur over WebGL) */}
      <header className="relative z-10 flex items-center justify-between px-5 sm:px-8 h-16">
        <span className="font-display text-lg font-bold tracking-tight text-white">
          {woken ? 'V4' : ''}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={muted ? 'Unmute voice greeting' : 'Mute voice greeting'}
            className="inline-flex items-center gap-2 min-h-[44px] px-3.5 rounded-xl bg-[#10131B]/90 border border-white/12 text-xs font-medium text-[#E2E8F0] hover:bg-[#191E2A] transition-colors whitespace-nowrap"
          >
            {muted ? <VolumeX className="w-4 h-4 text-[#F97316]" /> : <Volume2 className="w-4 h-4 text-[#7C6AF6]" />}
            <span>{muted ? 'Muted' : 'Mute'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              stopWakeAudio();
              onContinue();
            }}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-[#10131B]/90 border border-white/12 text-xs font-medium text-[#E2E8F0] hover:bg-[#191E2A] transition-colors whitespace-nowrap"
          >
            <span>Skip</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* Center prompt inside the ring */}
      <div className="pointer-events-none fixed inset-0 z-10 flex flex-col items-center justify-center px-6 text-center">
        {!woken ? (
          <div className="space-y-2 max-w-xs">
            <h1 className="font-display text-5xl sm:text-6xl font-bold tracking-tight text-white">V4</h1>
            <p className="text-sm text-[#9AA3B5]">
              Drag the ring to rotate
              {reducedMotion ? ' · Reduced motion active' : ''}
            </p>
          </div>
        ) : (
          <div className="space-y-3 max-w-md px-4 py-3 rounded-2xl bg-[#06070A]/75 border border-white/10">
            <p className="font-display text-xl sm:text-2xl font-semibold text-white leading-snug">
              “{V4_GREETING}”
            </p>
            <p className="text-xs text-[#9AA3B5]">
              Automatic substitute faculty scheduler · Asia/Kolkata
            </p>
          </div>
        )}
      </div>

      {/* Unified Bottom Action Dock (zero mid-flank clutter, no backdrop-filter over WebGL) */}
      <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-10 w-[min(92vw,480px)] pb-safe">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 p-2.5 rounded-2xl bg-[#0E1118]/92 border border-white/12">
          {!woken ? (
            <button
              type="button"
              onClick={handleWake}
              className="flex-1 min-h-[48px] px-5 rounded-xl bg-gradient-to-r from-[#F97316] via-[#EF4444] to-[#7C6AF6] hover:opacity-95 text-white font-display font-semibold text-sm tracking-wide transition-opacity whitespace-nowrap"
            >
              Tap to wake V4
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                stopWakeAudio();
                onContinue();
              }}
              className="flex-1 inline-flex items-center justify-center gap-2 min-h-[48px] px-5 rounded-xl bg-[#7C6AF6] hover:bg-[#6A57EC] text-white font-display font-semibold text-sm transition-colors whitespace-nowrap"
            >
              <span>Continue to sign in</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*"
            onChange={handleAudioUpload}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Upload custom wake audio file"
            className="inline-flex items-center justify-center gap-2 min-h-[48px] px-4 rounded-xl bg-[#161B26] hover:bg-[#1E2534] border border-white/10 text-xs font-medium text-[#CBD5E1] transition-colors whitespace-nowrap"
          >
            <Upload className="w-4 h-4 shrink-0" />
            <span className="max-w-[110px] truncate">{audioLabel || 'Custom audio'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
