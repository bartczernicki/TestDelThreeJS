// Probability examples come from the same snapshot as the server-rendered feature table.
const root = document.getElementById('systemone');

if (root) {
    const modes = JSON.parse(document.getElementById('systemone-data').textContent);
    const modeById = new Map(modes.map(mode => [mode.id, mode]));
    const modeButtons = [...root.querySelectorAll('[data-decision-mode]')];
    const canvas = document.getElementById('decision-canvas');
    const status = document.getElementById('decision-status');
    const resetButton = document.getElementById('decision-reset');
    const domEvents = new AbortController();
    const colors = { choice: 0x49dfc3, 'yes-no': 0xb49cff, score: 0xffbd66 };
    const percentages = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 });
    let selectedId = modes[0].id;
    let chart = null;
    let generation = 0;

    const selectedMode = () => modeById.get(selectedId);

    function updateMode(announce = false) {
        const mode = selectedMode();
        document.getElementById('decision-title').textContent = mode.title;
        document.getElementById('decision-subtitle').textContent = mode.subtitle;
        document.getElementById('decision-input').textContent = mode.exampleInput;
        document.getElementById('decision-question').textContent = mode.question;
        document.getElementById('decision-result').textContent = mode.resultValue;
        document.getElementById('decision-result-label').textContent = mode.resultLabel;
        document.getElementById('decision-explanation').textContent = mode.explanation;
        document.getElementById('decision-confidence').textContent = mode.hasConfidence
            ? 'Separate confidence is returned alongside the distribution.'
            : 'No separate confidence field; this output is P(Yes).';
        document.getElementById('decision-source').href = mode.sourceUrl;
        document.getElementById('decision-detail').dataset.mode = mode.id;
        root.dataset.mode = mode.id;
        const typeCode = document.getElementById('decision-type-code');
        if (typeCode) typeCode.textContent = mode.systemOneShape;

        for (const button of modeButtons) {
            button.setAttribute('aria-pressed', String(button.dataset.decisionMode === mode.id));
        }

        const distribution = document.getElementById('decision-distribution');
        const rows = mode.outcomes.map(outcome => {
            const item = document.createElement('div');
            item.className = 'distribution-item';
            const line = document.createElement('div');
            line.className = 'distribution-topline';
            const name = document.createElement('span');
            name.textContent = outcome.label;
            const value = document.createElement('span');
            value.textContent = percentages.format(outcome.probability);
            line.append(name, value);
            const track = document.createElement('div');
            track.className = 'distribution-track';
            track.setAttribute('aria-hidden', 'true');
            const fill = document.createElement('div');
            fill.className = 'distribution-fill';
            fill.style.width = `${outcome.probability * 100}%`;
            track.append(fill);
            item.append(line, track);
            return item;
        });
        distribution.replaceChildren(...rows);
        document.getElementById('decision-probability-total').textContent =
            percentages.format(mode.outcomes.reduce((sum, outcome) => sum + outcome.probability, 0));
        if (announce) {
            document.getElementById('decision-announcement').textContent =
                `${mode.title}. ${mode.resultLabel}: ${mode.resultValue}. Illustrative probabilities: ` +
                mode.outcomes.map(outcome => `${outcome.label} ${percentages.format(outcome.probability)}`).join(', ') + '.';
        }
        chart?.setMode(mode);
    }

    for (const button of modeButtons) {
        button.addEventListener('click', () => {
            const id = button.dataset.decisionMode;
            if (!modeById.has(id) || id === selectedId) return;
            selectedId = id;
            updateMode(true);
        }, { signal: domEvents.signal });
    }
    resetButton.addEventListener('click', () => chart?.reset(), { signal: domEvents.signal });

    function showFallback() {
        canvas.hidden = true;
        status.textContent = 'The 3D view is unavailable. The probability examples and complete feature comparison remain available below.';
        status.hidden = false;
        resetButton.disabled = true;
    }

    async function mountChart() {
        const currentGeneration = ++generation;
        status.textContent = 'Loading the interactive probability view…';
        status.hidden = false;
        canvas.hidden = false;
        try {
            const [THREE, { OrbitControls }] = await Promise.all([
                import('three'),
                import('three/addons/controls/OrbitControls.js')
            ]);
            if (currentGeneration !== generation) return;
            chart = createChart(THREE, OrbitControls);
            status.hidden = true;
            resetButton.disabled = false;
        } catch (error) {
            if (currentGeneration !== generation) return;
            chart?.dispose();
            chart = null;
            showFallback();
            console.warn('SystemOne probability view could not initialize.', error);
        }
    }

    function createChart(THREE, OrbitControls) {
        const stage = document.getElementById('decision-stage');
        const labels = document.getElementById('decision-labels');
        const sceneEvents = new AbortController();
        const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
        const scene = new THREE.Scene();
        scene.background = new THREE.Color(0x0b1526);
        const resources = new Set();
        const keep = resource => { resources.add(resource); return resource; };
        const activePointers = new Set();
        let renderer = null;
        let controls = null;
        let observer = null;
        let disposed = false;
        let pendingFrame = 0;
        let renderFrame = null;
        let pointerStart = null;
        let hoveredIndex = -1;
        let selectedOutcome = -1;
        let activeMode = selectedMode();
        let revealStart = performance.now();
        let revealProgress = motionPreference.matches ? 1 : 0;
        let bars = [];

        function dispose() {
            if (disposed) return;
            disposed = true;
            cancelAnimationFrame(pendingFrame);
            sceneEvents.abort();
            observer?.disconnect();
            controls?.removeEventListener('change', requestFrame);
            controls?.dispose();
            try {
                resources.forEach(resource => resource.dispose());
            } finally {
                renderer?.dispose();
                labels.replaceChildren();
            }
        }

        function failRendering(error) {
            dispose();
            chart = null;
            showFallback();
            console.warn('SystemOne probability view could not render.', error);
        }

        function requestFrame() {
            if (!disposed && !pendingFrame && !document.hidden && renderFrame) pendingFrame = requestAnimationFrame(renderFrame);
        }

        try {
            renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
            renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
            renderer.outputColorSpace = THREE.SRGBColorSpace;
            renderer.toneMapping = THREE.ACESFilmicToneMapping;
            renderer.toneMappingExposure = 1.1;

            const camera = new THREE.OrthographicCamera(-6, 6, 4, -4, .1, 100);
            camera.position.set(6.4, 7.4, 17);
            controls = new OrbitControls(camera, canvas);
            controls.target.set(0, 2.5, 0);
            controls.enablePan = false;
            controls.enableDamping = false;
            controls.minAzimuthAngle = -.55;
            controls.maxAzimuthAngle = .55;
            controls.minPolarAngle = .95;
            controls.maxPolarAngle = 1.4;
            controls.minZoom = .8;
            controls.maxZoom = 1.55;
            controls.rotateSpeed = .65;
            controls.zoomSpeed = .7;
            controls.update();
            controls.saveState();

            scene.add(new THREE.HemisphereLight(0xe2f3ff, 0x24334c, 2.5));
            const key = new THREE.DirectionalLight(0xffffff, 3);
            key.position.set(-6, 11, 10);
            scene.add(key);
            const rim = new THREE.DirectionalLight(0x94aaff, 1.8);
            rim.position.set(7, 7, -5);
            scene.add(rim);

            const platform = new THREE.Mesh(
                keep(new THREE.BoxGeometry(8.5, .16, 3.6)),
                keep(new THREE.MeshStandardMaterial({ color: 0x17273e, roughness: .65, metalness: .15 }))
            );
            platform.position.y = -.1;
            scene.add(platform);
            const grid = new THREE.GridHelper(9, 12, 0x38516a, 0x263d54);
            keep(grid.geometry);
            keep(grid.material);
            grid.position.y = -.012;
            grid.material.transparent = true;
            grid.material.opacity = .35;
            scene.add(grid);

            const axisLabels = [];
            for (let tick = 0; tick <= 100; tick += 20) {
                const y = tick / 100 * 5.2;
                const geometry = keep(new THREE.BufferGeometry()).setFromPoints([
                    new THREE.Vector3(-3.8, y, -.9), new THREE.Vector3(3.5, y, -.9)
                ]);
                scene.add(new THREE.Line(geometry, keep(new THREE.LineBasicMaterial({
                    color: 0x42566f, transparent: true, opacity: tick === 0 ? .7 : .3
                }))));
                const label = document.createElement('span');
                label.className = 'decision-axis-label';
                label.textContent = `${tick}%`;
                Object.assign(label.style, {
                    position: 'absolute', transform: 'translate(-115%, -50%)',
                    color: '#98afc8', font: '500 12px/1 system-ui, sans-serif', pointerEvents: 'none'
                });
                labels.append(label);
                axisLabels.push({ element: label, position: new THREE.Vector3(-3.8, y, -.9) });
            }

            const barGeometry = keep(new THREE.BoxGeometry(1.15, 1, 1.15));
            const edgeGeometry = keep(new THREE.EdgesGeometry(barGeometry));
            const capGeometry = keep(new THREE.BoxGeometry(1.15, .035, 1.15));
            const materialSets = new Map(modes.map(mode => [mode.id, mode.outcomes.map((_, index) => {
                const color = new THREE.Color(colors[mode.id]);
                color.multiplyScalar(1 - index * .12);
                return {
                    body: keep(new THREE.MeshStandardMaterial({
                        color, emissive: colors[mode.id], emissiveIntensity: .04,
                        metalness: .2, roughness: .36
                    })),
                    edge: keep(new THREE.LineBasicMaterial({ color: colors[mode.id], transparent: true, opacity: .5 }))
                };
            })]));
            const projected = new THREE.Vector3();
            const raycaster = new THREE.Raycaster();
            const pointer = new THREE.Vector2();

            function positionLabel(element, position) {
                projected.copy(position).project(camera);
                const inView = projected.z >= -1 && projected.z <= 1 &&
                    Math.abs(projected.x) <= 1 && Math.abs(projected.y) <= 1;
                element.hidden = !inView;
                if (inView) {
                    element.style.left = `${(projected.x * .5 + .5) * stage.clientWidth}px`;
                    element.style.top = `${(-projected.y * .5 + .5) * stage.clientHeight}px`;
                }
            }

            function setMode(mode) {
                for (const bar of bars) {
                    scene.remove(bar.group);
                    bar.label.remove();
                }
                activeMode = mode;
                hoveredIndex = -1;
                selectedOutcome = -1;
                canvas.style.cursor = 'grab';
                revealStart = performance.now();
                revealProgress = motionPreference.matches ? 1 : 0;
                bars = mode.outcomes.map((outcome, index) => {
                    const materials = materialSets.get(mode.id)[index];
                    materials.body.emissiveIntensity = .04;
                    materials.edge.opacity = .5;
                    const group = new THREE.Group();
                    group.position.x = (index - (mode.outcomes.length - 1) / 2) * 2.1;
                    const height = outcome.probability * 5.2;
                    const body = new THREE.Mesh(barGeometry, materials.body);
                    body.scale.y = height;
                    body.position.y = height / 2;
                    body.userData.outcomeIndex = index;
                    const edges = new THREE.LineSegments(edgeGeometry, materials.edge);
                    edges.scale.y = height;
                    edges.position.y = height / 2;
                    const cap = new THREE.Mesh(capGeometry, materials.body);
                    cap.position.y = height;
                    group.add(body, edges, cap);
                    scene.add(group);

                    const label = document.createElement('span');
                    label.className = 'decision-bar-label';
                    label.dataset.mode = mode.id;
                    const name = document.createElement('span');
                    name.className = 'decision-bar-name';
                    name.textContent = outcome.label;
                    const value = document.createElement('strong');
                    value.className = 'decision-bar-value';
                    value.textContent = percentages.format(outcome.probability);
                    label.append(name, value);
                    Object.assign(label.style, {
                        position: 'absolute', transform: 'translate(-50%, -100%)',
                        font: '500 14px/1.3 system-ui, sans-serif', textAlign: 'center',
                        color: `#${colors[mode.id].toString(16).padStart(6, '0')}`,
                        background: '#0b1526df', padding: '5px 3px', borderRadius: '5px',
                        pointerEvents: 'none', whiteSpace: 'nowrap'
                    });
                    Object.assign(name.style, {
                        display: 'block', color: '#c6d5e8',
                        fontSize: stage.clientWidth < 400 ? '12px' : '14px'
                    });
                    Object.assign(value.style, { display: 'block', fontSize: '16px' });
                    labels.append(label);
                    return { group, body, edges, label, height, outcome, index };
                });
                requestFrame();
            }

            function render(now) {
                pendingFrame = 0;
                if (disposed || document.hidden) return;
                try {
                    if (revealProgress < 1) {
                        revealProgress = motionPreference.matches ? 1 : Math.min((now - revealStart) / 500, 1);
                    }
                    const scale = 1 - Math.pow(1 - revealProgress, 3);
                    for (const bar of bars) bar.group.scale.y = Math.max(.001, scale);
                    renderer.render(scene, camera);
                    for (const label of axisLabels) positionLabel(label.element, label.position);
                    for (const bar of bars) {
                        positionLabel(bar.label, new THREE.Vector3(bar.group.position.x, bar.height * scale + .18, 0));
                    }
                    if (revealProgress < 1) requestFrame();
                } catch (error) {
                    failRendering(error);
                }
            }
            renderFrame = render;

            function resize() {
                const width = stage.clientWidth;
                const height = stage.clientHeight;
                if (!width || !height || disposed) return;
                const aspect = width / height;
                const viewHeight = Math.max(7.5, 9.6 / aspect);
                camera.left = -viewHeight * aspect / 2;
                camera.right = viewHeight * aspect / 2;
                camera.top = viewHeight / 2;
                camera.bottom = -viewHeight / 2;
                camera.updateProjectionMatrix();
                renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
                renderer.setSize(width, height, false);
                for (const bar of bars) {
                    bar.label.firstElementChild.style.fontSize = width < 400 ? '12px' : '14px';
                }
                requestFrame();
            }

            function hitOutcome(event) {
                const bounds = canvas.getBoundingClientRect();
                pointer.set((event.clientX - bounds.left) / bounds.width * 2 - 1,
                    -((event.clientY - bounds.top) / bounds.height) * 2 + 1);
                raycaster.setFromCamera(pointer, camera);
                return raycaster.intersectObjects(bars.map(bar => bar.body), false)[0]?.object.userData.outcomeIndex ?? -1;
            }

            function highlight() {
                for (const bar of bars) {
                    const active = bar.index === hoveredIndex || bar.index === selectedOutcome;
                    bar.body.material.emissiveIntensity = active ? .25 : .04;
                    bar.edges.material.opacity = active ? 1 : .5;
                    bar.label.dataset.selected = String(active);
                    bar.label.style.boxShadow = active ? '0 0 0 1px currentColor' : 'none';
                }
                requestFrame();
            }

            controls.addEventListener('change', requestFrame);
            canvas.addEventListener('pointerdown', event => {
                activePointers.add(event.pointerId);
                pointerStart = activePointers.size === 1 && event.isPrimary && event.button === 0
                    ? { id: event.pointerId, x: event.clientX, y: event.clientY, hasDragged: false } : null;
                hoveredIndex = -1;
                highlight();
            }, { signal: sceneEvents.signal });
            canvas.addEventListener('pointermove', event => {
                if (pointerStart?.id === event.pointerId &&
                    Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y) >= 6) pointerStart.hasDragged = true;
                if (event.buttons || event.pointerType === 'touch') return;
                const index = hitOutcome(event);
                if (index !== hoveredIndex) {
                    hoveredIndex = index;
                    canvas.style.cursor = index < 0 ? 'grab' : 'pointer';
                    highlight();
                }
            }, { signal: sceneEvents.signal });
            canvas.addEventListener('pointerup', event => {
                activePointers.delete(event.pointerId);
                if (activePointers.size === 0 && pointerStart?.id === event.pointerId && !pointerStart.hasDragged &&
                    Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y) < 6) {
                    const index = hitOutcome(event);
                    if (index >= 0) {
                        selectedOutcome = index;
                        const outcome = activeMode.outcomes[index];
                        document.getElementById('decision-announcement').textContent =
                            `${activeMode.title}: ${outcome.label}, ${percentages.format(outcome.probability)} illustrative probability.`;
                        highlight();
                    }
                }
                pointerStart = null;
            }, { signal: sceneEvents.signal });
            canvas.addEventListener('pointercancel', event => {
                activePointers.delete(event.pointerId);
                pointerStart = null;
            }, { signal: sceneEvents.signal });
            canvas.addEventListener('pointerleave', () => {
                hoveredIndex = -1;
                highlight();
            }, { signal: sceneEvents.signal });
            canvas.addEventListener('keydown', event => {
                switch (event.key) {
                    case 'ArrowLeft': controls.rotateLeft(.12); break;
                    case 'ArrowRight': controls.rotateLeft(-.12); break;
                    case 'ArrowUp': controls.rotateUp(.08); break;
                    case 'ArrowDown': controls.rotateUp(-.08); break;
                    case '+':
                    case '=': camera.zoom = Math.min(controls.maxZoom, camera.zoom * 1.1); break;
                    case '-': camera.zoom = Math.max(controls.minZoom, camera.zoom / 1.1); break;
                    case 'Home': controls.reset(); break;
                    default: return;
                }
                event.preventDefault();
                camera.updateProjectionMatrix();
                controls.update();
                requestFrame();
            }, { signal: sceneEvents.signal });
            canvas.addEventListener('webglcontextlost', event => {
                event.preventDefault();
                dispose();
                chart = null;
                showFallback();
            }, { signal: sceneEvents.signal });
            document.addEventListener('visibilitychange', requestFrame, { signal: sceneEvents.signal });
            motionPreference.addEventListener('change', requestFrame, { signal: sceneEvents.signal });
            observer = new ResizeObserver(resize);
            observer.observe(stage);
            setMode(selectedMode());
            resize();
            return { setMode, dispose, reset: () => { controls.reset(); requestFrame(); } };
        } catch (error) {
            dispose();
            throw error;
        }
    }

    window.addEventListener('pagehide', event => {
        ++generation;
        chart?.dispose();
        chart = null;
        if (!event.persisted) domEvents.abort();
    }, { signal: domEvents.signal });
    window.addEventListener('pageshow', event => {
        if (event.persisted) mountChart();
    }, { signal: domEvents.signal });

    updateMode();
    mountChart();
}
