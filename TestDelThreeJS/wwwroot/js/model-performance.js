// The HTML comparison remains usable even when the optional WebGL view cannot load.
const root = document.getElementById('model-performance');

if (root) {
    const models = JSON.parse(document.getElementById('model-performance-data').textContent);
    const modelById = new Map(models.map(model => [model.id, model]));
    const filterButtons = [...root.querySelectorAll('[data-model-filter]')];
    const choiceButtons = [...root.querySelectorAll('#model-choices [data-model-id]')];
    const tableRows = [...root.querySelectorAll('#model-table tbody tr[data-model-id]')];
    const status = document.getElementById('chart-status');
    const canvas = document.getElementById('chart-canvas');
    const resetButton = document.getElementById('reset-view');
    const domEvents = new AbortController();
    const groupName = group => group === 'open' ? 'Open-weight' : 'Proprietary frontier';
    const state = { filter: 'all', selectedId: models[0].id };
    let chart = null;
    let generation = 0;

    const visibleModels = () => models.filter(model => state.filter === 'all' || model.group === state.filter);

    function updateSelection(announce = false) {
        const selected = modelById.get(state.selectedId);
        document.getElementById('selected-group').textContent = groupName(selected.group);
        document.getElementById('selected-name').textContent = selected.name;
        document.getElementById('selected-provider').textContent = selected.provider;
        document.getElementById('selected-variant').textContent = selected.variant;
        document.getElementById('selected-score').textContent = selected.score;
        document.getElementById('selected-analysis').href = selected.analysisUrl;
        document.getElementById('model-detail').dataset.group = selected.group;

        const licenseLink = document.getElementById('selected-license');
        licenseLink.hidden = !selected.licenseUrl;
        if (selected.licenseUrl) licenseLink.href = selected.licenseUrl;
        else licenseLink.removeAttribute('href');

        for (const button of choiceButtons) {
            button.setAttribute('aria-pressed', String(button.dataset.modelId === selected.id));
        }
        for (const row of tableRows) {
            row.dataset.selected = String(row.dataset.modelId === selected.id);
        }
        if (announce) {
            document.getElementById('selection-announcement').textContent =
                `${selected.name}, ${selected.score} index points, ${groupName(selected.group)}.`;
        }
        chart?.refresh();
    }

    function selectModel(id) {
        const model = modelById.get(id);
        if (!model || (state.filter !== 'all' && model.group !== state.filter)) return;
        state.selectedId = id;
        updateSelection(true);
    }

    for (const button of choiceButtons) {
        button.addEventListener('click', () => selectModel(button.dataset.modelId), { signal: domEvents.signal });
    }
    for (const button of filterButtons) {
        button.addEventListener('click', () => {
            state.filter = button.dataset.modelFilter;
            const visible = visibleModels();
            for (const filter of filterButtons) {
                filter.setAttribute('aria-pressed', String(filter === button));
            }
            for (const choice of choiceButtons) {
                choice.hidden = !visible.some(model => model.id === choice.dataset.modelId);
            }
            document.getElementById('chart-count').textContent = `${visible.length} models`;
            if (!visible.some(model => model.id === state.selectedId)) state.selectedId = visible[0].id;
            updateSelection(true);
        }, { signal: domEvents.signal });
    }
    resetButton.addEventListener('click', () => chart?.reset(), { signal: domEvents.signal });

    function showFallback() {
        status.textContent = 'The 3D view is unavailable. You can still explore every score in the comparison table below.';
        status.hidden = false;
        canvas.hidden = true;
        resetButton.disabled = true;
    }

    async function mountChart() {
        const currentGeneration = ++generation;
        status.textContent = 'Loading the interactive 3D comparison…';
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
            console.warn('Model performance 3D view could not initialize.', error);
        }
    }

    function createChart(THREE, OrbitControls) {
        const stage = document.getElementById('chart-stage');
        const labels = document.getElementById('chart-labels');
        const sceneEvents = new AbortController();
        const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
        const colors = { open: 0x49dfc3, proprietary: 0xffbd66 };
        const scene = new THREE.Scene();
        scene.background = new THREE.Color(0x0b1526);
        let disposed = false;
        let pendingFrame = 0;
        let hoveredId = null;
        let pointerStart = null;
        const activePointers = new Set();
        const resources = new Set();
        const keep = resource => { resources.add(resource); return resource; };
        let renderer = null;
        let controls = null;
        let observer = null;
        let changeHandler = null;
        let revealProgress = motionPreference.matches ? 1 : 0;
        const revealStart = performance.now();

        function dispose() {
            if (disposed) return;
            disposed = true;
            cancelAnimationFrame(pendingFrame);
            sceneEvents.abort();
            observer?.disconnect();
            if (changeHandler) controls?.removeEventListener('change', changeHandler);
            controls?.dispose();
            scene.traverse(object => {
                if (object.geometry) resources.add(object.geometry);
                for (const material of object.material ? [].concat(object.material) : []) {
                    resources.add(material);
                    for (const value of Object.values(material)) if (value?.isTexture) resources.add(value);
                }
            });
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
            console.warn('Model performance 3D view could not render.', error);
        }

        try {
            renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
            renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
            renderer.outputColorSpace = THREE.SRGBColorSpace;
            renderer.toneMapping = THREE.ACESFilmicToneMapping;
            renderer.toneMappingExposure = 1.15;

            const camera = new THREE.OrthographicCamera(-7, 7, 5, -5, 0.1, 100);
            camera.position.set(7.5, 9.7, 18);
            controls = new OrbitControls(camera, canvas);
            controls.target.set(0, 3.3, 0);
            controls.enablePan = false;
            controls.enableDamping = false;
            controls.minAzimuthAngle = -0.6;
            controls.maxAzimuthAngle = 0.6;
            controls.minPolarAngle = 0.85;
            controls.maxPolarAngle = 1.4;
            controls.minZoom = 0.75;
            controls.maxZoom = 1.65;
            controls.rotateSpeed = 0.65;
            controls.zoomSpeed = 0.7;
            controls.update();
            controls.saveState();

            scene.add(new THREE.HemisphereLight(0xd8efff, 0x253248, 2.4));
            const keyLight = new THREE.DirectionalLight(0xffffff, 3.1);
            keyLight.position.set(-5, 12, 9);
            scene.add(keyLight);
            const rimLight = new THREE.DirectionalLight(0x739bff, 2);
            rimLight.position.set(7, 8, -5);
            scene.add(rimLight);

            const platform = new THREE.Mesh(
                keep(new THREE.BoxGeometry(12, 0.18, 3.8)),
                keep(new THREE.MeshStandardMaterial({ color: 0x142139, roughness: 0.7, metalness: 0.15 }))
            );
            platform.position.y = -0.12;
            scene.add(platform);
            const floor = new THREE.GridHelper(12, 12, 0x2d4560, 0x21334a);
            keep(floor.geometry);
            keep(floor.material);
            floor.position.y = -0.018;
            floor.material.transparent = true;
            floor.material.opacity = 0.4;
            scene.add(floor);

            const projectedLabels = [];
            for (let tick = 0; tick <= 70; tick += 10) {
                const y = tick / 10;
                const geometry = keep(new THREE.BufferGeometry()).setFromPoints([
                    new THREE.Vector3(-5.1, y, -0.8), new THREE.Vector3(5.1, y, -0.8)
                ]);
                scene.add(new THREE.Line(geometry, keep(new THREE.LineBasicMaterial({
                    color: 0x3e526b, transparent: true, opacity: tick === 0 ? 0.75 : 0.28
                }))));
                const label = document.createElement('span');
                label.className = 'chart-axis-label';
                label.textContent = tick;
                label.setAttribute('aria-hidden', 'true');
                Object.assign(label.style, {
                    position: 'absolute', transform: 'translate(-130%, -50%)', color: '#91a6c1',
                    font: '500 12px/1 system-ui, sans-serif', pointerEvents: 'none'
                });
                labels.append(label);
                projectedLabels.push({ element: label, position: new THREE.Vector3(-5.1, y, -0.8) });
            }

            const barGeometry = keep(new THREE.BoxGeometry(1.05, 1, 1.05));
            const edgeGeometry = keep(new THREE.EdgesGeometry(barGeometry));
            const capGeometry = keep(new THREE.BoxGeometry(1.05, 0.035, 1.05));
            const bars = models.map(model => {
                const group = new THREE.Group();
                const height = model.score / 10;
                const material = keep(new THREE.MeshStandardMaterial({
                    color: colors[model.group], metalness: 0.23, roughness: 0.35,
                    emissive: colors[model.group], emissiveIntensity: 0.035
                }));
                const body = new THREE.Mesh(barGeometry, material);
                body.scale.y = height;
                body.position.y = height / 2;
                body.userData.modelId = model.id;
                group.add(body);
                const edges = new THREE.LineSegments(edgeGeometry, keep(new THREE.LineBasicMaterial({
                    color: colors[model.group], transparent: true, opacity: 0.38
                })));
                edges.scale.y = height;
                edges.position.y = height / 2;
                group.add(edges);
                const cap = new THREE.Mesh(capGeometry, material);
                cap.position.y = height;
                group.add(cap);
                scene.add(group);
                const label = document.createElement('span');
                label.className = 'bar-label';
                label.dataset.group = model.group;
                label.textContent = model.score;
                label.setAttribute('aria-hidden', 'true');
                Object.assign(label.style, {
                    position: 'absolute', transform: 'translate(-50%, -100%)',
                    font: '650 15px/1.2 system-ui, sans-serif', pointerEvents: 'none',
                    color: model.group === 'open' ? '#70ead5' : '#ffd098',
                    background: '#0b1526d9', padding: '4px 8px', borderRadius: '6px'
                });
                labels.append(label);
                return { model, group, body, cap, edges, label, height };
            });
            const raycaster = new THREE.Raycaster();
            const pointer = new THREE.Vector2();
            const projected = new THREE.Vector3();

            function requestFrame() {
                if (!disposed && !pendingFrame && !document.hidden) pendingFrame = requestAnimationFrame(render);
            }

            function positionLabel(element, position) {
                projected.copy(position).project(camera);
                const inView = projected.z >= -1 && projected.z <= 1 &&
                    Math.abs(projected.x) <= 1 && Math.abs(projected.y) <= 1;
                element.hidden = !inView;
                if (inView) {
                    element.style.left = `${(projected.x * 0.5 + 0.5) * stage.clientWidth}px`;
                    element.style.top = `${(-projected.y * 0.5 + 0.5) * stage.clientHeight}px`;
                }
            }

            function render(now) {
                pendingFrame = 0;
                if (disposed || document.hidden) return;
                try {
                    if (revealProgress < 1) {
                        revealProgress = motionPreference.matches ? 1 : Math.min((now - revealStart) / 700, 1);
                    }
                    const revealScale = 1 - Math.pow(1 - revealProgress, 3);
                    for (const bar of bars) bar.group.scale.y = Math.max(0.001, revealScale);
                    renderer.render(scene, camera);
                    for (const label of projectedLabels) positionLabel(label.element, label.position);
                    for (const bar of bars) {
                        if (bar.group.visible) {
                            positionLabel(bar.label, new THREE.Vector3(bar.group.position.x, bar.height * revealScale + 0.22, 0));
                        } else bar.label.hidden = true;
                    }
                    if (revealProgress < 1) requestFrame();
                } catch (error) {
                    failRendering(error);
                }
            }

            function refresh() {
                hoveredId = null;
                const visible = visibleModels();
                for (const bar of bars) {
                    const index = visible.findIndex(model => model.id === bar.model.id);
                    bar.group.visible = index !== -1;
                    bar.group.position.x = (index - (visible.length - 1) / 2) * 1.55;
                }
                updateHighlights();
            }

            function updateHighlights() {
                for (const bar of bars) {
                    const selected = bar.model.id === state.selectedId;
                    const hovered = bar.model.id === hoveredId;
                    bar.body.material.emissiveIntensity = hovered ? 0.32 : selected ? 0.18 : 0.035;
                    bar.edges.material.opacity = hovered || selected ? 0.9 : 0.38;
                    bar.label.dataset.selected = String(selected);
                    bar.label.style.boxShadow = selected ? `0 0 0 1px ${bar.model.group === 'open' ? '#49dfc3' : '#ffbd66'}` : 'none';
                }
                requestFrame();
            }

            function hitModel(event) {
                const bounds = canvas.getBoundingClientRect();
                pointer.set((event.clientX - bounds.left) / bounds.width * 2 - 1,
                    -((event.clientY - bounds.top) / bounds.height) * 2 + 1);
                raycaster.setFromCamera(pointer, camera);
                return raycaster.intersectObjects(bars.filter(bar => bar.group.visible).map(bar => bar.body), false)[0]?.object.userData.modelId ?? null;
            }

            function resize() {
                const width = stage.clientWidth;
                const height = stage.clientHeight;
                if (!width || !height || disposed) return;
                const aspect = width / height;
                const viewHeight = Math.max(9.2, 12.7 / aspect);
                camera.left = -viewHeight * aspect / 2;
                camera.right = viewHeight * aspect / 2;
                camera.top = viewHeight / 2;
                camera.bottom = -viewHeight / 2;
                camera.updateProjectionMatrix();
                renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
                renderer.setSize(width, height, false);
                requestFrame();
            }

            changeHandler = requestFrame;
            controls.addEventListener('change', changeHandler);
            canvas.addEventListener('pointerdown', event => {
                activePointers.add(event.pointerId);
                pointerStart = activePointers.size === 1 && event.isPrimary && event.button === 0
                    ? { x: event.clientX, y: event.clientY, id: event.pointerId, hasDragged: false }
                    : null;
                hoveredId = null;
                updateHighlights();
            }, { signal: sceneEvents.signal });
            canvas.addEventListener('pointermove', event => {
                if (pointerStart?.id === event.pointerId &&
                    Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y) >= 6) {
                    pointerStart.hasDragged = true;
                }
                if (event.buttons || event.pointerType === 'touch') return;
                const hit = hitModel(event);
                if (hit !== hoveredId) {
                    hoveredId = hit;
                    canvas.style.cursor = hit ? 'pointer' : 'grab';
                    updateHighlights();
                }
            }, { signal: sceneEvents.signal });
            canvas.addEventListener('pointerup', event => {
                activePointers.delete(event.pointerId);
                if (activePointers.size === 0 && pointerStart?.id === event.pointerId && !pointerStart.hasDragged &&
                    Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y) < 6) {
                    const hit = hitModel(event);
                    if (hit) selectModel(hit);
                }
                pointerStart = null;
            }, { signal: sceneEvents.signal });
            canvas.addEventListener('pointercancel', event => {
                activePointers.delete(event.pointerId);
                pointerStart = null;
            }, { signal: sceneEvents.signal });
            canvas.addEventListener('pointerleave', () => {
                hoveredId = null;
                updateHighlights();
            }, { signal: sceneEvents.signal });
            canvas.addEventListener('keydown', event => {
                switch (event.key) {
                    case 'ArrowLeft': controls.rotateLeft(0.12); break;
                    case 'ArrowRight': controls.rotateLeft(-0.12); break;
                    case 'ArrowUp': controls.rotateUp(0.08); break;
                    case 'ArrowDown': controls.rotateUp(-0.08); break;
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

            refresh();
            resize();
            return { refresh, dispose, reset: () => { controls.reset(); requestFrame(); } };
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

    updateSelection();
    mountChart();
}
