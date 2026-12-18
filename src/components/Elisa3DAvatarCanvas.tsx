import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { getElisaVocalAmplitude } from '../lib/elisaSinging';

interface Elisa3DAvatarCanvasProps {
  isSpeaking: boolean;
  isSinging: boolean;
  isListening: boolean;
  className?: string;
}

export const Elisa3DAvatarCanvas: React.FC<Elisa3DAvatarCanvasProps> = ({
  isSpeaking,
  isSinging,
  isListening,
  className = '',
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef({ isSpeaking, isSinging, isListening });

  useEffect(() => {
    stateRef.current = { isSpeaking, isSinging, isListening };
  }, [isSpeaking, isSinging, isListening]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = Math.max(220, container.clientWidth || 300);
    const height = Math.max(150, container.clientHeight || 176);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#070d1b');

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 50);
    camera.position.set(0, 0.08, 4.1);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'low-power' });
    } catch {
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const ambientLight = new THREE.AmbientLight('#bae6fd', 0.9);
    scene.add(ambientLight);

    const keyLight = new THREE.DirectionalLight('#38bdf8', 2.2);
    keyLight.position.set(2.2, 2.5, 3.2);
    scene.add(keyLight);

    const rimLight = new THREE.PointLight('#facc15', 1.6, 10);
    rimLight.position.set(-2.2, -0.5, 2.4);
    scene.add(rimLight);

    // Avatar group
    const avatarGroup = new THREE.Group();
    scene.add(avatarGroup);

    // Smooth holographic visage core
    const headGeo = new THREE.SphereGeometry(0.76, 36, 36);
    headGeo.scale(0.86, 1.06, 0.88);
    const headMat = new THREE.MeshStandardMaterial({
      color: '#0f294a',
      emissive: '#0c4a6e',
      emissiveIntensity: 0.45,
      roughness: 0.28,
      metalness: 0.55,
    });
    const headMesh = new THREE.Mesh(headGeo, headMat);
    avatarGroup.add(headMesh);

    // Sleek wireframe halo overlay
    const wireGeo = new THREE.IcosahedronGeometry(0.84, 2);
    wireGeo.scale(0.88, 1.08, 0.9);
    const wireMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      wireframe: true,
      transparent: true,
      opacity: 0.16,
    });
    const wireMesh = new THREE.Mesh(wireGeo, wireMat);
    avatarGroup.add(wireMesh);

    // Expressive eyes
    const eyeGeo = new THREE.CapsuleGeometry(0.055, 0.08, 6, 12);
    const eyeMat = new THREE.MeshStandardMaterial({
      color: '#e0f2fe',
      emissive: '#38bdf8',
      emissiveIntensity: 1.8,
      roughness: 0.1,
    });
    const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
    leftEye.position.set(-0.23, 0.16, 0.62);
    leftEye.rotation.z = Math.PI / 2;
    const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
    rightEye.position.set(0.23, 0.16, 0.62);
    rightEye.rotation.z = Math.PI / 2;
    avatarGroup.add(leftEye, rightEye);

    // Real-time lip-sync equalizer bars (mouth)
    const mouthBars: THREE.Mesh[] = [];
    const barGeo = new THREE.BoxGeometry(0.055, 0.1, 0.06);
    const barMat = new THREE.MeshStandardMaterial({
      color: '#7dd3fc',
      emissive: '#38bdf8',
      emissiveIntensity: 1.6,
      roughness: 0.2,
    });
    for (let i = 0; i < 7; i += 1) {
      const bar = new THREE.Mesh(barGeo, barMat);
      bar.position.set((i - 3) * 0.072, -0.24, 0.62 - Math.abs(i - 3) * 0.02);
      avatarGroup.add(bar);
      mouthBars.push(bar);
    }

    // Audio-reactive orbital rings
    const ringGeo = new THREE.TorusGeometry(1.16, 0.02, 16, 80);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.55,
    });
    const outerRing = new THREE.Mesh(ringGeo, ringMat);
    outerRing.rotation.x = 0.28;
    scene.add(outerRing);

    const innerRingGeo = new THREE.TorusGeometry(1.02, 0.014, 14, 72);
    const innerRingMat = new THREE.MeshBasicMaterial({
      color: '#facc15',
      transparent: true,
      opacity: 0.35,
    });
    const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
    innerRing.rotation.y = 0.35;
    scene.add(innerRing);

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(180, Math.round(entry.contentRect.width));
        const h = Math.max(120, Math.round(entry.contentRect.height));
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    resizeObserver.observe(container);

    let rafId = 0;
    const startTime = performance.now();

    const animate = (now: number) => {
      const t = (now - startTime) / 1000;
      const { isSpeaking: spk, isSinging: sing, isListening: listen } = stateRef.current;
      const liveAmp = getElisaVocalAmplitude();
      const synthPulse = spk
        ? Math.max(liveAmp, 0.25 + Math.abs(Math.sin(t * 11)) * 0.45)
        : sing
          ? Math.max(liveAmp, 0.35 + Math.abs(Math.sin(t * 8)) * 0.5)
          : listen
            ? 0.14 + Math.abs(Math.sin(t * 3.5)) * 0.12
            : 0.04;

      // Subtle human breathing + head tilt
      avatarGroup.position.y = Math.sin(t * 1.8) * 0.035;
      avatarGroup.rotation.y = Math.sin(t * 0.7) * 0.12;
      avatarGroup.rotation.x = Math.sin(t * 0.9) * 0.04 - (listen ? 0.04 : 0);

      // Periodic natural eye blink
      const blinkCycle = t % 4.2;
      const blinkScale = blinkCycle > 4.02 ? 0.12 : 1;
      leftEye.scale.x = blinkScale;
      rightEye.scale.x = blinkScale;

      // Dynamic lip-sync wave across 7 mouth bars
      mouthBars.forEach((bar, idx) => {
        const centerWeight = 1 - Math.abs(idx - 3) * 0.18;
        const harmonic = 0.75 + 0.35 * Math.sin(t * 16 + idx * 1.15);
        const h = Math.max(0.22, synthPulse * 2.5 * centerWeight * harmonic);
        bar.scale.y = h;
      });

      // Audio-reactive ring shimmer & color shift (Amber when singing, Sky when talking/idle)
      const targetColor = sing ? '#facc15' : spk ? '#38bdf8' : listen ? '#34d399' : '#38bdf8';
      ringMat.color.set(targetColor);
      barMat.emissive.set(targetColor);
      eyeMat.emissive.set(sing ? '#facc15' : '#38bdf8');

      const ringScale = 1 + synthPulse * 0.14;
      outerRing.scale.set(ringScale, ringScale, 1);
      outerRing.rotation.z = t * 0.25;
      outerRing.rotation.y = Math.sin(t * 0.6) * 0.25;

      innerRing.scale.set(1 + synthPulse * 0.09, 1 + synthPulse * 0.09, 1);
      innerRing.rotation.z = -t * 0.34;
      innerRing.rotation.x = Math.cos(t * 0.7) * 0.3;

      wireMesh.rotation.y = -t * 0.12;
      wireMat.opacity = 0.14 + synthPulse * 0.22;

      renderer.render(scene, camera);
      rafId = window.requestAnimationFrame(animate);
    };

    rafId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      headGeo.dispose();
      headMat.dispose();
      wireGeo.dispose();
      wireMat.dispose();
      eyeGeo.dispose();
      eyeMat.dispose();
      barGeo.dispose();
      barMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      innerRingGeo.dispose();
      innerRingMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={mountRef}
      aria-label="ELISA 3D audio-reactive voice avatar"
      className={`relative overflow-hidden bg-[#070d1b] ${className}`}
    />
  );
};
