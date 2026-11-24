import { WIDTH, HEIGHT, SCENE_CENTERS, sampleTimeline, seededRandom } from './claude-code-timeline.js';
import { createStoryPanels } from './claude-code-panels.js';

// Every visible state is a function of time. Pausing, seeking and frame review use
// this exact renderer, rather than a second approximation of the animation.
export async function createExplainer(canvas) {
    const [THREE, { EffectComposer }, { RenderPass }, { UnrealBloomPass }, { ShaderPass }, { OutputPass }] = await Promise.all([
        import('three'),
        import('three/addons/postprocessing/EffectComposer.js'),
        import('three/addons/postprocessing/RenderPass.js'),
        import('three/addons/postprocessing/UnrealBloomPass.js'),
        import('three/addons/postprocessing/ShaderPass.js'),
        import('three/addons/postprocessing/OutputPass.js')
    ]);

    const resources = new Set();
    const keep = value => { resources.add(value); return value; };
    let renderer;
    let composer;
    let panels;
    let disposed = false;
    let lastTime = 0;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, WIDTH / HEIGHT, .1, 240);
    scene.add(camera);

    function dispose() {
        if (disposed) return;
        disposed = true;
        panels?.dispose();
        if (composer) {
            for (const pass of composer.passes) pass.dispose?.();
            composer.dispose();
        }
        for (const resource of resources) resource.dispose?.();
        renderer?.dispose();
    }

    try {
        renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
        renderer.setPixelRatio(1);
        renderer.setSize(WIDTH, HEIGHT, false);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.NeutralToneMapping;
        renderer.toneMappingExposure = 1;
        renderer.setClearColor(0x050611, 1);

        const domeMaterial = keep(new THREE.ShaderMaterial({
            side: THREE.BackSide,
            depthWrite: false,
            uniforms: { uTime: { value: 0 } },
            vertexShader: `
                varying vec3 vDirection;
                void main() {
                    vDirection = normalize(position);
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                }
            `,
            fragmentShader: `
                varying vec3 vDirection;
                uniform float uTime;
                float blob(vec3 direction, vec3 center, float softness) {
                    return pow(max(dot(direction, normalize(center)), 0.0), softness);
                }
                void main() {
                    vec3 d = normalize(vDirection);
                    float drift = sin(uTime * .12) * .04;
                    vec3 color = vec3(.006, .008, .025);
                    color += vec3(.29, .075, .72) * blob(d, vec3(-.65 + drift, .42, -.7), 7.0) * 1.4;
                    color += vec3(.95, .24, .065) * blob(d, vec3(.85, -.22, -.65), 10.0) * 1.1;
                    color += vec3(.045, .20, .82) * blob(d, vec3(-.1, -.72, -.7), 6.0) * 1.25;
                    color += vec3(.72, .09, .39) * blob(d, vec3(.42, .72, -.9), 11.0) * 1.15;
                    color += vec3(.28, .29, .36) * blob(d, vec3(.1, .9, .35), 12.0) * 1.6;
                    gl_FragColor = vec4(color, 1.0);
                }
            `
        }));
        const domeGeometry = keep(new THREE.SphereGeometry(100, 48, 32));
        const dome = new THREE.Mesh(domeGeometry, domeMaterial);
        dome.position.z = -7;
        scene.add(dome);

        // The same procedural light field is reflected by the physical glass.
        // PMREM is generated once; nothing is downloaded from an HDRI service.
        const environmentScene = new THREE.Scene();
        environmentScene.add(new THREE.Mesh(domeGeometry, domeMaterial));
        const pmrem = new THREE.PMREMGenerator(renderer);
        try {
            const environment = keep(pmrem.fromScene(environmentScene, .04, .1, 200));
            scene.environment = environment.texture;
            scene.environmentIntensity = 1.35;
        } finally {
            pmrem.dispose();
        }
        scene.add(new THREE.HemisphereLight(0xe5d9ff, 0x1d1635, 1.3));
        const violetLight = new THREE.DirectionalLight(0xd6bdff, 2.7);
        violetLight.position.set(-12, 24, 32);
        const orangeLight = new THREE.DirectionalLight(0xffb17c, 3.3);
        orangeLight.position.set(24, 7, 18);
        const blueLight = new THREE.DirectionalLight(0x749eff, 2.8);
        blueLight.position.set(-6, -18, -20);
        scene.add(violetLight, orangeLight, blueLight);

        panels = createStoryPanels(THREE);
        panels.groups.forEach((group, index) => {
            group.position.fromArray(SCENE_CENTERS[index]);
            scene.add(group);
        });
        camera.add(panels.reveal);

        const connectorPoints = [
            [-25, .4, -1], [-18, .4, -1], [-10, 3, -4],
            [-2, 5.4, -11], [8, 5.5, -14], [16, -3.6, -19],
            [11, -12, -14], [1, -14.6, -6], [-7, -14.5, -3]
        ].map(point => new THREE.Vector3(...point));
        const connectorCurve = new THREE.CatmullRomCurve3(connectorPoints, false, 'catmullrom', .35);
        const tubeSegments = 600;
        const tubeRadialSegments = 8;
        const tubeGeometry = keep(new THREE.TubeGeometry(connectorCurve, tubeSegments, .042, tubeRadialSegments, false));
        const faintTube = new THREE.Mesh(tubeGeometry, keep(new THREE.MeshBasicMaterial({
            color: 0xb26082, transparent: true, opacity: .13, depthWrite: false
        })));
        scene.add(faintTube);
        // Separate geometry allows a faint complete guide and a drawing-on core.
        const drawingGeometry = keep(tubeGeometry.clone());
        const tube = new THREE.Mesh(drawingGeometry, keep(new THREE.MeshBasicMaterial({
            color: new THREE.Color(3.5, .9, .32), toneMapped: false
        })));
        scene.add(tube);
        const head = new THREE.Mesh(keep(new THREE.SphereGeometry(.13, 16, 12)), keep(new THREE.MeshBasicMaterial({
            color: new THREE.Color(7, 3.2, 1.4), toneMapped: false
        })));
        scene.add(head);

        const random = seededRandom(42819);
        const sampledCameraPath = Array.from({ length: 301 }, (_, index) => sampleTimeline(index / 20).cameraPosition);
        const panelCenters = SCENE_CENTERS.map(center => new THREE.Vector3(...center));

        function decorationPosition() {
            for (let attempt = 0; attempt < 2000; attempt++) {
                const position = new THREE.Vector3((random() - .5) * 65, (random() - .5) * 43, -30 + random() * 48);
                const intersectsPanel = panelCenters.some(center =>
                    Math.abs(position.x - center.x) < 8.6 && Math.abs(position.y - center.y - 1) < 8 && Math.abs(position.z - center.z) < 4.5);
                const intersectsCamera = sampledCameraPath.some(point =>
                    (point[0] - position.x) ** 2 + (point[1] - position.y) ** 2 + (point[2] - position.z) ** 2 < 5 ** 2);
                if (!intersectsPanel && !intersectsCamera) return position;
            }
            // Guaranteed out of the story and flight corridor even on a changed layout.
            return new THREE.Vector3(37, 22, -28);
        }

        const decorationMaterial = keep(new THREE.MeshPhysicalMaterial({
            color: 0xf8edff, metalness: 0, roughness: .12, transmission: 1,
            thickness: .6, ior: 1.46, dispersion: .24, clearcoat: 1,
            clearcoatRoughness: .1, envMapIntensity: 1.5
        }));
        const decorationShapes = [
            keep(new THREE.SphereGeometry(.58, 20, 16)),
            keep(new THREE.TorusGeometry(.58, .11, 10, 36)),
            keep(new THREE.IcosahedronGeometry(.72, 0))
        ];
        const dummy = new THREE.Object3D();
        const decorationGroups = decorationShapes.map(geometry => {
            const mesh = keep(new THREE.InstancedMesh(geometry, decorationMaterial, 9));
            mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            const instances = Array.from({ length: 9 }, () => ({
                position: decorationPosition(), phase: random() * Math.PI * 2,
                scale: .6 + random() * .6, speed: (random() - .5) * .2
            }));
            scene.add(mesh);
            return { mesh, instances };
        });

        const orbGeometry = keep(new THREE.SphereGeometry(1, 8, 6));
        const orbs = keep(new THREE.InstancedMesh(orbGeometry, keep(new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false })), 54));
        const orbColors = [new THREE.Color(4, 1.35, .55), new THREE.Color(.8, 1.1, 4), new THREE.Color(2.3, .5, 3.3)];
        for (let index = 0; index < orbs.count; index++) {
            dummy.position.copy(decorationPosition());
            dummy.rotation.set(0, 0, 0);
            dummy.scale.setScalar(.025 + random() * .05);
            dummy.updateMatrix();
            orbs.setMatrixAt(index, dummy.matrix);
            orbs.setColorAt(index, orbColors[index % orbColors.length]);
        }
        scene.add(orbs);

        const confettiGeometry = keep(new THREE.PlaneGeometry(.095, .18));
        const confettiMaterial = keep(new THREE.MeshStandardMaterial({
            color: 0xffffff, side: THREE.DoubleSide, roughness: .4, metalness: .22,
            transparent: true, depthWrite: false
        }));
        const confetti = keep(new THREE.InstancedMesh(confettiGeometry, confettiMaterial, 192));
        confetti.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        confetti.frustumCulled = false;
        const confettiColors = [0xff8a4c, 0xfad0ef, 0xb093ff, 0x88baff, 0xffffff];
        const confettiSeeds = Array.from({ length: confetti.count }, (_, index) => {
            confetti.setColorAt(index, new THREE.Color(confettiColors[index % confettiColors.length]));
            return {
                vx: (random() - .5) * 8, vy: 3.5 + random() * 5,
                vz: (random() - .5) * 4, spin: (random() - .5) * 9,
                phase: random() * Math.PI * 2, scale: .65 + random() * .8
            };
        });
        scene.add(confetti);

        const gl = renderer.getContext();
        if (!renderer.extensions.has('EXT_color_buffer_float')) {
            throw new Error('This graphics device does not support the HDR rendering used by this explainer.');
        }
        const supportedSamples = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES);
        const samples = Math.max(0, ...Array.from(supportedSamples || []).filter(value => value <= 4));
        const target = new THREE.WebGLRenderTarget(WIDTH, HEIGHT, {
            type: THREE.HalfFloatType, samples, depthBuffer: true, stencilBuffer: false
        });
        composer = new EffectComposer(renderer, target);
        composer.setPixelRatio(1);
        composer.setSize(WIDTH, HEIGHT);
        composer.addPass(new RenderPass(scene, camera));
        // A threshold above diffuse white prevents the typography from blooming.
        const bloom = new UnrealBloomPass(new THREE.Vector2(WIDTH, HEIGHT), .24, .32, 1.2);
        composer.addPass(bloom);
        composer.addPass(new OutputPass());
        const finish = new ShaderPass({
            uniforms: {
                tDiffuse: { value: null }, uTime: { value: 0 },
                uResolution: { value: new THREE.Vector2(WIDTH, HEIGHT) }
            },
            vertexShader: `
                varying vec2 vUv;
                void main() {
                    vUv = uv;
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                }
            `,
            fragmentShader: `
                uniform sampler2D tDiffuse;
                uniform vec2 uResolution;
                uniform float uTime;
                varying vec2 vUv;
                float hash(vec2 p) {
                    return fract(sin(dot(p, vec2(127.1, 311.7)) + uTime * 19.19) * 43758.5453);
                }
                void main() {
                    vec2 centered = vUv - .5;
                    vec2 offset = centered * dot(centered, centered) * .0022;
                    vec3 color = vec3(
                        texture2D(tDiffuse, clamp(vUv + offset, .001, .999)).r,
                        texture2D(tDiffuse, vUv).g,
                        texture2D(tDiffuse, clamp(vUv - offset, .001, .999)).b
                    );
                    float vignette = 1.0 - .25 * smoothstep(.08, .58, dot(centered, centered));
                    float grain = (hash(floor(vUv * uResolution)) - .5) * .012;
                    gl_FragColor = vec4(max(color * vignette + grain, 0.0), 1.0);
                }
            `
        });
        composer.addPass(finish);

        function renderAt(time) {
            if (disposed) throw new Error('The explainer has been disposed.');
            if (renderer.getContext().isContextLost()) throw new Error('The graphics context was lost. Reload this page to try again.');
            const state = sampleTimeline(time);
            lastTime = state.time;
            camera.position.fromArray(state.cameraPosition);
            camera.lookAt(...state.cameraTarget);
            camera.updateMatrixWorld();
            panels.renderAt(state.time);
            domeMaterial.uniforms.uTime.value = state.time;
            drawingGeometry.setDrawRange(0, Math.floor(state.connectorProgress * tubeSegments) * tubeRadialSegments * 6);
            head.position.copy(connectorCurve.getPointAt(state.connectorProgress));
            for (const { mesh, instances } of decorationGroups) {
                instances.forEach((instance, index) => {
                    dummy.position.copy(instance.position);
                    dummy.position.y += Math.sin(state.time * .3 + instance.phase) * .15;
                    dummy.rotation.set(instance.phase + state.time * instance.speed, instance.phase * .6 + state.time * .07, instance.phase * .3);
                    dummy.scale.setScalar(instance.scale);
                    dummy.updateMatrix();
                    mesh.setMatrixAt(index, dummy.matrix);
                });
                mesh.instanceMatrix.needsUpdate = true;
            }
            const age = state.confettiAge;
            confetti.visible = age >= 0 && age <= 3.2;
            if (confetti.visible) {
                confettiMaterial.opacity = 1 - THREE.MathUtils.smoothstep(age, 2.3, 3.2);
                const origin = SCENE_CENTERS[3];
                confettiSeeds.forEach((seed, index) => {
                    dummy.position.set(origin[0] + 2.6 + seed.vx * age, origin[1] + 1.1 + seed.vy * age - 4.25 * age * age, origin[2] + 1.5 + seed.vz * age);
                    dummy.rotation.set(seed.phase + age * seed.spin, seed.phase * .6 + age * seed.spin * .7, seed.phase * .4 + age * seed.spin * .5);
                    dummy.scale.setScalar(seed.scale);
                    dummy.updateMatrix();
                    confetti.setMatrixAt(index, dummy.matrix);
                });
                confetti.instanceMatrix.needsUpdate = true;
            }
            finish.uniforms.uTime.value = state.frame / 60;
            composer.render(1 / 60);
        }

        renderAt(0);
        return {
            renderAt,
            dispose,
            screenshot() {
                renderAt(lastTime);
                return canvas.toDataURL('image/png');
            }
        };
    } catch (error) {
        dispose();
        throw error;
    }
}
