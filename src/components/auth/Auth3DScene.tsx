import { useEffect, useRef } from "react";
import * as THREE from "three";

const EMBER_HEX = 0xf5a524;
const VIOLET_HEX = 0x8b5cf6;

/**
 * Lightweight, interactive Three.js wireframe telemetry node mesh.
 * Mounted exclusively behind Login and Signup screens and fully disposed on unmount.
 */
function Auth3DScene() {
    const containerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;

        let renderer: THREE.WebGLRenderer | null = null;
        let animationFrameId = 0;

        const disposables: Array<{ dispose: () => void }> = [];

        try {
            renderer = new THREE.WebGLRenderer({
                alpha: true,
                antialias: true,
                powerPreference: "low-power",
            });
        } catch {
            // Gracefully fall back to the CSS dot-grid & radial aura if WebGL is unavailable
            return;
        }

        const width = container.clientWidth || window.innerWidth;
        const height = container.clientHeight || window.innerHeight;

        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
        renderer.setSize(width, height);
        renderer.setClearColor(0x000000, 0);

        const canvas = renderer.domElement;
        canvas.style.width = "100%";
        canvas.style.height = "100%";
        canvas.style.display = "block";
        container.appendChild(canvas);

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
        camera.position.set(0, 0, 7.2);

        const group = new THREE.Group();
        scene.add(group);

        // Outer Violet telemetry geodesic wireframe
        const outerGeo = new THREE.IcosahedronGeometry(2.45, 1);
        const outerWireGeo = new THREE.WireframeGeometry(outerGeo);
        const outerMat = new THREE.LineBasicMaterial({
            color: VIOLET_HEX,
            transparent: true,
            opacity: 0.34,
        });
        const outerMesh = new THREE.LineSegments(outerWireGeo, outerMat);
        group.add(outerMesh);
        disposables.push(outerGeo, outerWireGeo, outerMat);

        // Inner Ember core wireframe
        const innerGeo = new THREE.IcosahedronGeometry(1.42, 0);
        const innerWireGeo = new THREE.WireframeGeometry(innerGeo);
        const innerMat = new THREE.LineBasicMaterial({
            color: EMBER_HEX,
            transparent: true,
            opacity: 0.48,
        });
        const innerMesh = new THREE.LineSegments(innerWireGeo, innerMat);
        group.add(innerMesh);
        disposables.push(innerGeo, innerWireGeo, innerMat);

        // Telemetry vertex nodes alternating Ember & Violet
        const posAttr = outerGeo.getAttribute("position");
        const emberPositions: number[] = [];
        const violetPositions: number[] = [];
        const seen = new Set<string>();

        for (let i = 0; i < posAttr.count; i += 1) {
            const x = posAttr.getX(i);
            const y = posAttr.getY(i);
            const z = posAttr.getZ(i);
            const key = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
            if (seen.has(key)) continue;
            seen.add(key);

            if (seen.size % 2 === 0) {
                emberPositions.push(x, y, z);
            } else {
                violetPositions.push(x, y, z);
            }
        }

        const emberNodesGeo = new THREE.BufferGeometry();
        emberNodesGeo.setAttribute("position", new THREE.Float32BufferAttribute(emberPositions, 3));
        const emberNodesMat = new THREE.PointsMaterial({
            color: EMBER_HEX,
            size: 0.095,
            transparent: true,
            opacity: 0.9,
        });
        const emberNodes = new THREE.Points(emberNodesGeo, emberNodesMat);
        group.add(emberNodes);
        disposables.push(emberNodesGeo, emberNodesMat);

        const violetNodesGeo = new THREE.BufferGeometry();
        violetNodesGeo.setAttribute("position", new THREE.Float32BufferAttribute(violetPositions, 3));
        const violetNodesMat = new THREE.PointsMaterial({
            color: VIOLET_HEX,
            size: 0.085,
            transparent: true,
            opacity: 0.85,
        });
        const violetNodes = new THREE.Points(violetNodesGeo, violetNodesMat);
        group.add(violetNodes);
        disposables.push(violetNodesGeo, violetNodesMat);

        // Orbital telemetry ring
        const ringGeo = new THREE.TorusGeometry(3.1, 0.012, 8, 96);
        const ringMat = new THREE.MeshBasicMaterial({
            color: EMBER_HEX,
            transparent: true,
            opacity: 0.22,
        });
        const ringMesh = new THREE.Mesh(ringGeo, ringMat);
        ringMesh.rotation.x = Math.PI / 2.6;
        ringMesh.rotation.y = Math.PI / 8;
        group.add(ringMesh);
        disposables.push(ringGeo, ringMat);

        // Interactive pointer tracking
        const targetPointer = { x: 0, y: 0 };
        const currentPointer = { x: 0, y: 0 };

        function handlePointerMove(event: PointerEvent) {
            const nx = (event.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
            const ny = (event.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
            targetPointer.x = nx;
            targetPointer.y = ny;
        }

        function handleResize() {
            if (!container || !renderer) return;
            const w = container.clientWidth || window.innerWidth;
            const h = container.clientHeight || window.innerHeight;
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
            renderer.setSize(w, h);
        }

        const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
        let reduceMotion = motionQuery.matches;

        function handleMotionChange(e: MediaQueryListEvent) {
            reduceMotion = e.matches;
        }

        window.addEventListener("pointermove", handlePointerMove, { passive: true });
        window.addEventListener("resize", handleResize);
        motionQuery.addEventListener("change", handleMotionChange);

        let lastTime = performance.now();

        const renderFrame = (now: number) => {
            const dt = Math.min(0.05, (now - lastTime) / 1000);
            lastTime = now;

            if (!reduceMotion) {
                outerMesh.rotation.y += dt * 0.14;
                outerMesh.rotation.x += dt * 0.05;
                emberNodes.rotation.copy(outerMesh.rotation);
                violetNodes.rotation.copy(outerMesh.rotation);

                innerMesh.rotation.y -= dt * 0.22;
                innerMesh.rotation.z += dt * 0.08;
                ringMesh.rotation.z += dt * 0.06;
            }

            currentPointer.x += (targetPointer.x - currentPointer.x) * 0.06;
            currentPointer.y += (targetPointer.y - currentPointer.y) * 0.06;

            group.rotation.y = currentPointer.x * 0.42;
            group.rotation.x = currentPointer.y * 0.26;

            renderer?.render(scene, camera);

            if (!reduceMotion) {
                animationFrameId = window.requestAnimationFrame(renderFrame);
            }
        };

        if (reduceMotion) {
            group.rotation.set(0.22, -0.35, 0);
            renderer.render(scene, camera);
        } else {
            animationFrameId = window.requestAnimationFrame(renderFrame);
        }

        return () => {
            if (animationFrameId) {
                window.cancelAnimationFrame(animationFrameId);
            }
            window.removeEventListener("pointermove", handlePointerMove);
            window.removeEventListener("resize", handleResize);
            motionQuery.removeEventListener("change", handleMotionChange);

            for (const item of disposables) {
                item.dispose();
            }

            if (renderer) {
                renderer.dispose();
                if (renderer.domElement.parentNode === container) {
                    container.removeChild(renderer.domElement);
                }
            }
        };
    }, []);

    return (
        <div
            ref={containerRef}
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 -z-5 opacity-75 dark:opacity-90"
        />
    );
}

export default Auth3DScene;
