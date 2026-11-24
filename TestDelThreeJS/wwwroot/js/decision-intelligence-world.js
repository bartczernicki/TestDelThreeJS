import { WIDTH, HEIGHT, FPS, DURATION, CHAPTERS, SCENE_POSITIONS, DIAGRAM_VIEWPORT, DIAGRAM_FOV, sampleTimeline, progress, easeInOutCubic } from './decision-intelligence-timeline.js';
import { createFrameworkDiagrams } from './decision-intelligence-diagrams.js';

const PALETTE = Object.freeze({
    paper: '#f7f5ef', panel: '#fbfaf6', subtle: '#efede6', ink: '#36342f',
    heading: '#2c2b27', muted: '#6b685e', green: '#3d6252', line: '#d7d3c8'
});
const SERIF = 'Georgia, "Times New Roman", serif';
const SANS = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const WEBSITE = 'www.DecisionIntelligenceBook.ai';

function write(ctx, value, x, y, size, options = {}) {
    ctx.font = `${options.weight || 400} ${size}px ${options.sans ? SANS : SERIF}`;
    ctx.fillStyle = options.color || PALETTE.ink;
    ctx.textAlign = options.align || 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(value, x, y);
}

function wrap(ctx, value, x, y, width, size, lineHeight, options = {}) {
    ctx.font = `${options.weight || 400} ${size}px ${options.sans ? SANS : SERIF}`;
    let baseline = y;
    for (const paragraph of value.split('\n')) {
        let line = '';
        for (const word of paragraph.split(/\s+/)) {
            const next = line ? `${line} ${word}` : word;
            if (line && ctx.measureText(next).width > width) {
                write(ctx, line, x, baseline, size, options);
                baseline += lineHeight;
                line = word;
            } else line = next;
        }
        if (line) write(ctx, line, x, baseline, size, options);
        baseline += lineHeight;
    }
    return baseline;
}

function roundedPath(ctx, x, y, width, height, radius) {
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + width - radius, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
    ctx.lineTo(x + width, y + height - radius);
    ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    ctx.lineTo(x + radius, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
}

// The moving, postprocessed 3D diagrams are composited inside a fixed editorial
// layout. The final HUD pass keeps the captions and website sharp and stationary.
export async function createExplainer(canvas) {
    const [THREE, { EffectComposer }, { RenderPass }, { UnrealBloomPass }] = await Promise.all([
        import('three'),
        import('three/addons/postprocessing/EffectComposer.js'),
        import('three/addons/postprocessing/RenderPass.js'),
        import('three/addons/postprocessing/UnrealBloomPass.js')
    ]);
    const element = document.getElementById('decision-intelligence-content');
    const stages = JSON.parse(element?.textContent || 'null');
    if (!Array.isArray(stages) || stages.length !== 5) throw new Error('The five framework stages are required.');

    const resources = new Set();
    const keep = value => { resources.add(value); return value; };
    const layers = [];
    const scene = new THREE.Scene();
    scene.name = 'di-presentation';
    scene.background = new THREE.Color(PALETTE.paper);
    const camera = new THREE.OrthographicCamera(-WIDTH / 2, WIDTH / 2, HEIGHT / 2, -HEIGHT / 2, .1, 5000);
    camera.name = 'di-presentation-camera';
    camera.position.z = 2000;
    const diagramScene = new THREE.Scene();
    diagramScene.name = 'di-diagrams';
    diagramScene.background = new THREE.Color(PALETTE.panel);
    const diagramCamera = new THREE.PerspectiveCamera(DIAGRAM_FOV, DIAGRAM_VIEWPORT.width / DIAGRAM_VIEWPORT.height, 10, 10000);
    diagramCamera.name = 'di-diagram-camera';
    const screenScene = new THREE.Scene();
    screenScene.name = 'di-screen';
    const screenCamera = new THREE.OrthographicCamera(-WIDTH / 2, WIDTH / 2, HEIGHT / 2, -HEIGHT / 2, .1, 10);
    screenCamera.name = 'di-screen-camera';
    screenCamera.position.z = 5;
    let renderer;
    let composer;
    let diagramTarget;
    let diagrams;
    let disposed = false;
    let lastTime = 0;

    function dispose() {
        if (disposed) return;
        disposed = true;
        diagrams?.dispose();
        if (composer) {
            for (const pass of composer.passes) pass.dispose?.();
            composer.dispose();
        } else diagramTarget?.dispose();
        for (const resource of resources) resource.dispose?.();
        layers.length = 0;
        scene.clear();
        diagramScene.clear();
        screenScene.clear();
        renderer?.dispose();
    }

    try {
        renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
        renderer.setPixelRatio(1);
        renderer.setSize(WIDTH, HEIGHT, false);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.NoToneMapping;
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        scene.add(new THREE.AmbientLight(0xffffff, 1));
        const light = new THREE.DirectionalLight(0xfffaf0, 1.25);
        light.position.set(-700, 900, 1600);
        light.castShadow = true;
        light.shadow.mapSize.set(1024, 1024);
        Object.assign(light.shadow.camera, { left: -1200, right: 1200, top: 900, bottom: -900, near: 10, far: 3500 });
        light.shadow.camera.updateProjectionMatrix();
        light.shadow.bias = -.0005;
        keep(light.shadow);
        scene.add(light);

        const paper = keep(new THREE.ShaderMaterial({
            depthWrite: false,
            uniforms: {
                uTime: { value: 0 },
                uPaper: { value: new THREE.Color(PALETTE.paper) },
                uGreen: { value: new THREE.Color('#dee5d9') }
            },
            vertexShader: `
                varying vec2 vUv;
                void main() {
                    vUv = uv;
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                }
            `,
            fragmentShader: `
                varying vec2 vUv;
                uniform float uTime;
                uniform vec3 uPaper;
                uniform vec3 uGreen;
                float grain(vec2 p) {
                    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
                }
                void main() {
                    vec2 p = vUv;
                    float wave = sin(p.x * 5.0 + p.y * 2.0 - uTime * .18) * .5 + .5;
                    float wash = exp(-pow((p.y - .25 - sin(p.x * 3.0 + uTime * .12) * .14) * 3.0, 2.0));
                    float rings = pow(max(0.0, sin(length((p - vec2(.82, .48)) * vec2(1.7, 1.0)) * 28.0 - uTime * .4)), 20.0);
                    vec3 color = mix(uPaper, uGreen, wash * (.08 + wave * .1) + rings * .024);
                    color += (grain(floor(p * vec2(1920.0, 1080.0))) - .5) * .003;
                    gl_FragColor = vec4(color, 1.0);
                    #include <colorspace_fragment>
                }
            `
        }));
        const backdrop = new THREE.Mesh(keep(new THREE.PlaneGeometry(WIDTH, HEIGHT)), paper);
        backdrop.position.z = -40;
        scene.add(backdrop);
        const shadow = new THREE.Mesh(keep(new THREE.PlaneGeometry(2300, 1400)), keep(new THREE.ShadowMaterial({ opacity: .1 })));
        shadow.position.z = -25;
        shadow.receiveShadow = true;
        scene.add(shadow);

        diagrams = createFrameworkDiagrams(THREE, { register: keep });
        diagrams.groups.forEach((group, index) => {
            group.position.fromArray(SCENE_POSITIONS[index]);
            diagramScene.add(group);
        });
        diagramScene.add(new THREE.HemisphereLight(0xfffcf5, 0xb4bcae, 1.1));
        const diagramLight = new THREE.DirectionalLight(0xffffff, .75);
        diagramScene.add(diagramLight, diagramLight.target);

        const gl = renderer.getContext();
        const hdr = renderer.extensions.has('EXT_color_buffer_float');
        const supportedSamples = hdr ? gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) : [];
        const samples = Math.max(0, ...Array.from(supportedSamples || []).filter(value => value <= 4));
        diagramTarget = new THREE.WebGLRenderTarget(DIAGRAM_VIEWPORT.width, DIAGRAM_VIEWPORT.height, {
            type: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType,
            samples, depthBuffer: true, stencilBuffer: false
        });
        composer = new EffectComposer(renderer, diagramTarget);
        composer.renderToScreen = false;
        composer.setPixelRatio(1);
        composer.setSize(DIAGRAM_VIEWPORT.width, DIAGRAM_VIEWPORT.height);
        composer.addPass(new RenderPass(diagramScene, diagramCamera));
        if (hdr) {
            // Diffuse paper and typography stay below the threshold. Only the
            // HDR connector heads and edge glints receive a restrained glow.
            composer.addPass(new UnrealBloomPass(new THREE.Vector2(DIAGRAM_VIEWPORT.width, DIAGRAM_VIEWPORT.height), .16, .22, 1.1));
        }

        function layer(width, height, painter, dissolve = false) {
            const surface = document.createElement('canvas');
            surface.width = Math.round(width);
            surface.height = Math.round(height);
            const ctx = surface.getContext('2d');
            if (!ctx) throw new Error('Canvas drawing is unavailable.');
            const texture = keep(new THREE.CanvasTexture(surface));
            texture.colorSpace = THREE.SRGBColorSpace;
            const material = keep(new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false }));
            const mesh = new THREE.Mesh(keep(new THREE.PlaneGeometry(width, height)), material);
            layers.push({ surface, ctx, texture, painter, dissolve });
            return mesh;
        }

        function slab(width, height, radius, depth = 9) {
            const shape = new THREE.Shape();
            const x = -width / 2, y = -height / 2;
            shape.moveTo(x + radius, y);
            shape.lineTo(x + width - radius, y);
            shape.quadraticCurveTo(x + width, y, x + width, y + radius);
            shape.lineTo(x + width, y + height - radius);
            shape.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
            shape.lineTo(x + radius, y + height);
            shape.quadraticCurveTo(x, y + height, x, y + height - radius);
            shape.lineTo(x, y + radius);
            shape.quadraticCurveTo(x, y, x + radius, y);
            const geometry = keep(new THREE.ExtrudeGeometry(shape, {
                depth, bevelEnabled: true, bevelThickness: 1.5, bevelSize: 1.5, bevelSegments: 2, curveSegments: 8
            }));
            geometry.translate(0, 0, -depth / 2);
            const face = keep(new THREE.MeshBasicMaterial({ color: PALETTE.panel }));
            const side = keep(new THREE.MeshStandardMaterial({ color: PALETTE.line, roughness: .94 }));
            const mesh = new THREE.Mesh(geometry, [face, side]);
            mesh.castShadow = true;
            return mesh;
        }

        const board = new THREE.Group();
        board.position.y = 95;
        board.add(slab(1680, 560, 14));
        scene.add(board);
        const copy = layer(740, 500, (ctx, width, height, state) => {
            const stage = state.stageIndex >= 0 ? stages[state.stageIndex] : null;
            const tag = stage ? `STAGE 0${state.stageIndex + 1}` : state.chapterIndex === 0 ? 'A PROCESS FOR IMPORTANT CHOICES' : 'A CONTINUOUS PRACTICE';
            write(ctx, tag, 32, 42, 21, { sans: true, color: PALETTE.green, weight: 500 });
            const title = stage ? stage.title.split(' ') : state.chapterIndex === 0 ? ['Decision Intelligence', 'Framework'] : ['Improve the process.', 'Improve the odds.'];
            title.forEach((line, index) => {
                let size = 64;
                ctx.font = `${size}px ${SERIF}`;
                while (ctx.measureText(line).width > 676 && size > 50) ctx.font = `${size -= 2}px ${SERIF}`;
                write(ctx, line, 32, 136 + index * 77, size, { color: PALETTE.heading });
            });
            const caption = stage ? stage.caption : state.chapterIndex === 0
                ? 'A repeatable process for important choices.'
                : 'AI can assist where useful.\nPeople retain judgment.';
            wrap(ctx, caption, 34, 284, 665, 35, 47);
            ctx.strokeStyle = PALETTE.line;
            ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(34, 412); ctx.lineTo(700, 412); ctx.stroke();
            if (stage) {
                write(ctx, 'AI SUPPORT, WHERE USEFUL', 34, 444, 18, { sans: true, color: PALETTE.muted, weight: 500 });
                write(ctx, stage.aiSupport, 34, 480, 27, { sans: true, color: PALETTE.green });
            } else {
                write(ctx, state.chapterIndex === 0 ? 'Five stages. One connected framework.' : 'Learn. Refine. Repeat.', 34, 468, 27, { sans: true, color: PALETTE.green });
            }
        }, true);
        copy.position.set(-445, 0, 8);
        board.add(copy);
        const diagramFace = keep(new THREE.MeshBasicMaterial({ map: composer.readBuffer.texture, toneMapped: false }));
        const diagramView = new THREE.Mesh(keep(new THREE.PlaneGeometry(DIAGRAM_VIEWPORT.width, DIAGRAM_VIEWPORT.height)), diagramFace);
        diagramView.name = 'di-diagram-viewport';
        diagramView.position.set(
            DIAGRAM_VIEWPORT.x + DIAGRAM_VIEWPORT.width / 2 - WIDTH / 2,
            HEIGHT / 2 - DIAGRAM_VIEWPORT.y - DIAGRAM_VIEWPORT.height / 2,
            9
        );
        scene.add(diagramView);

        const nodeGroups = stages.map((stage, index) => {
            const group = new THREE.Group();
            group.position.set(-700 + index * 350, -320, 0);
            group.add(slab(280, 114, 9, 6));
            const face = layer(280, 114, (ctx, width, height, state) => {
                const closing = state.chapterIndex === 6;
                const current = state.stageIndex === index;
                const complete = closing || state.stageIndex > index;
                roundedPath(ctx, 2, 2, width - 4, height - 4, 8);
                ctx.fillStyle = current ? '#e7ede5' : PALETTE.panel;
                ctx.fill();
                ctx.strokeStyle = current || complete ? PALETTE.green : PALETTE.line;
                ctx.lineWidth = current ? 2.5 : 1;
                ctx.stroke();
                write(ctx, `0${index + 1}`, 18, 29, 18, { sans: true, color: current || complete ? PALETTE.green : PALETTE.muted });
                const words = stage.title.split(' ');
                write(ctx, words[0], 18, 63, 26, { color: current ? PALETTE.green : PALETTE.ink });
                write(ctx, words.slice(1).join(' '), 18, 95, 26, { color: current ? PALETTE.green : PALETTE.ink });
            });
            face.position.z = 5;
            group.add(face);
            scene.add(group);
            return { group, face };
        });

        const connectors = [];
        for (let index = 0; index < 4; index++) {
            const material = keep(new THREE.MeshBasicMaterial({ color: PALETTE.line }));
            const line = new THREE.Mesh(keep(new THREE.CylinderGeometry(1.1, 1.1, 70, 8)), material);
            line.rotation.z = Math.PI / 2;
            line.position.set(-525 + index * 350, -320, 1);
            const dot = new THREE.Mesh(keep(new THREE.SphereGeometry(3.6, 10, 8)), keep(new THREE.MeshBasicMaterial({ color: PALETTE.green })));
            scene.add(line, dot);
            connectors.push({ line, dot, material });
        }

        const feedbackCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(700, -382, 3), new THREE.Vector3(855, -402, 3),
            new THREE.Vector3(400, -427, 3), new THREE.Vector3(-400, -427, 3),
            new THREE.Vector3(-855, -402, 3), new THREE.Vector3(-700, -382, 3)
        ], false, 'catmullrom', .1);
        const feedbackSegments = 180;
        const feedback = new THREE.Mesh(keep(new THREE.TubeGeometry(feedbackCurve, feedbackSegments, 1.15, 6, false)), keep(new THREE.MeshBasicMaterial({ color: PALETTE.green })));
        const feedbackHead = new THREE.Mesh(keep(new THREE.SphereGeometry(4, 10, 8)), keep(new THREE.MeshBasicMaterial({ color: PALETTE.green })));
        scene.add(feedback, feedbackHead);

        const hud = layer(WIDTH, HEIGHT, (ctx, width, height, state) => {
            write(ctx, 'DECISION INTELLIGENCE WITH AI', 120, 82, 23, { sans: true, color: PALETTE.green, weight: 500 });
            const title = state.stageIndex >= 0 ? `0${state.stageIndex + 1} / 05` : state.chapterIndex === 0 ? 'INTRODUCTION' : 'THE COMPLETE FRAMEWORK';
            write(ctx, title, 1800, 82, 22, { sans: true, color: PALETTE.muted, align: 'right' });
            ctx.fillStyle = PALETTE.line;
            ctx.fillRect(120, 111, 1680, 2);
            ctx.fillStyle = PALETTE.green;
            ctx.fillRect(120, 111, 1680 * state.time / DURATION, 2);
            ctx.fillStyle = '#e8ebe2';
            roundedPath(ctx, 120, 750, 1680, 34, 3); ctx.fill();
            write(ctx, 'Assurance accompanies every stage: before, during, and after action.', 960, 774, 22, {
                sans: true, color: PALETTE.green, align: 'center'
            });
            ctx.save();
            ctx.globalAlpha = .55;
            ctx.font = `500 26px ${SANS}`;
            ctx.fillStyle = PALETTE.ink;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(WEBSITE, 960, 1000);
            ctx.restore();
        });
        hud.material.depthTest = false;
        hud.renderOrder = 1000;
        screenScene.add(hud);

        function renderAt(time) {
            if (disposed) throw new Error('The framework animation has been disposed.');
            if (renderer.getContext().isContextLost()) throw new Error('The graphics context was lost.');
            const sample = sampleTimeline(time);
            const state = sample;
            lastTime = state.time;
            paper.uniforms.uTime.value = state.time;
            diagramCamera.position.fromArray(state.camera.position);
            diagramCamera.lookAt(...state.camera.target);
            diagramLight.position.set(state.camera.target[0] - 500, state.camera.target[1] + 650, state.camera.target[2] + 950);
            diagramLight.target.position.fromArray(state.camera.target);
            diagrams.groups.forEach((group, index) => {
                group.visible = index === state.chapterIndex || (state.transitionProgress < 1 && index === state.previousChapterIndex);
            });
            diagrams.renderAt(state.time, state);
            for (let index = 0; index < nodeGroups.length; index++) {
                const { group, face } = nodeGroups[index];
                const enter = state.chapterIndex === 0 ? progress(state.time, .15 + index * .16, .9 + index * .16) : 1;
                group.position.y = -320 - (1 - enter) * 15;
                face.material.opacity = .3 + enter * .7;
            }
            for (let index = 0; index < connectors.length; index++) {
                const { line, dot, material } = connectors[index];
                const completed = state.chapterIndex === 6 || state.stageIndex > index;
                material.color.set(completed ? PALETTE.green : PALETTE.line);
                dot.visible = completed || state.stageIndex === index;
                dot.position.set(line.position.x - 35 + ((state.time * .24 + index * .13) % 1) * 70, -320, 3);
            }
            feedback.visible = feedbackHead.visible = state.chapterIndex === 6;
            const feedbackProgress = progress(state.time, 25, 28);
            feedback.geometry.setDrawRange(0, Math.floor(feedbackProgress * feedbackSegments) * 6 * 6);
            feedbackHead.position.copy(feedbackCurve.getPointAt(feedbackProgress));

            for (const { surface, ctx, texture, painter, dissolve } of layers) {
                ctx.clearRect(0, 0, surface.width, surface.height);
                ctx.save();
                const start = CHAPTERS[state.chapterIndex].start;
                const blend = state.chapterIndex > 0 ? easeInOutCubic(progress(state.time, start, start + .28)) : 1;
                if (dissolve && blend < 1) {
                    const previous = sampleTimeline(start - 1 / FPS);
                    ctx.globalAlpha = 1 - blend;
                    painter(ctx, surface.width, surface.height, previous);
                    ctx.globalAlpha = blend;
                }
                painter(ctx, surface.width, surface.height, state);
                ctx.restore();
                texture.needsUpdate = true;
            }
            renderer.autoClear = true;
            composer.render(0);
            diagramFace.map = composer.readBuffer.texture;
            renderer.render(scene, camera);
            renderer.autoClear = false;
            renderer.clearDepth();
            renderer.render(screenScene, screenCamera);
            renderer.autoClear = true;
        }

        renderAt(0);
        return {
            renderAt,
            screenshot() {
                renderAt(lastTime);
                return canvas.toDataURL('image/png');
            },
            dispose
        };
    } catch (error) {
        dispose();
        throw error;
    }
}
