// Playback and saved stills always sample the same time-based renderer.
export function mountMotionPlayer({ prefix, loadModules, downloadName = prefix }) {
    const root = document.getElementById(`${prefix}-player`);
    if (!root) return null;
    const canvas = document.getElementById(`${prefix}-canvas`);
    const shell = document.getElementById(`${prefix}-shell`);
    const status = document.getElementById(`${prefix}-status`);
    const controlStatus = document.getElementById(`${prefix}-control-status`);
    const playButton = document.getElementById(`${prefix}-play`);
    const replayButton = document.getElementById(`${prefix}-replay`);
    const fullscreenButton = document.getElementById(`${prefix}-fullscreen`);
    const saveFrameButton = document.getElementById(`${prefix}-save-frame`);
    const scrubber = document.getElementById(`${prefix}-scrub`);
    const timeOutput = document.getElementById(`${prefix}-time`);
    const chapterOutput = document.getElementById(`${prefix}-chapter`);
    const chapterButtons = [...root.querySelectorAll('[data-chapter-id]')];
    const reviewButtons = [...root.querySelectorAll('[data-review-time]')];
    const frameLinks = [...root.querySelectorAll('[data-frame-link]')];
    const viewport = canvas.parentElement;
    const events = new AbortController();
    const downloadUrls = new Set();
    const downloadTimers = new Set();
    let duration = Number(scrubber.max) || 15;
    let width = canvas.width || 1920;
    let height = canvas.height || 1080;
    let fps = 60;
    let chapters = [{ id: chapterButtons[0]?.dataset.chapterId ?? 'intro', label: chapterOutput.textContent || 'Introduction', start: 0, preview: 0 }];
    let world = null;
    let ready = false;
    let playing = false;
    let position = 0;
    let playbackOffset = 0;
    let startedAt = 0;
    let pendingFrame = 0;
    let lastRenderedFrame = -1;
    let generation = 0;
    let disposed = false;
    let initialization;

    const clampTime = value => Math.max(0, Math.min(duration, Number.isFinite(value) ? value : 0));
    const currentPosition = now => playing ? clampTime(playbackOffset + (now - startedAt) / 1000) : position;
    const currentChapter = () => chapters.findLast(chapter => chapter.start <= position) ?? chapters[0];

    // Fullscreen object-fit:contain can add letterboxing inside the canvas
    // element. Hit areas follow the actual image, independently of the camera.
    function updateFrameLinks() {
        if (!frameLinks.length) return;
        const bounds = canvas.getBoundingClientRect();
        const scale = Math.min(bounds.width / width, bounds.height / height);
        for (const link of frameLinks) {
            if (!ready || canvas.hidden || !scale || !Number.isFinite(scale)) {
                link.hidden = true;
                continue;
            }
            const parentBounds = (link.parentElement || viewport).getBoundingClientRect();
            const frameX = Number(link.dataset.frameX);
            const frameY = Number(link.dataset.frameY);
            const frameWidth = Number(link.dataset.frameWidth);
            const frameHeight = Number(link.dataset.frameHeight);
            if (![frameX, frameY, frameWidth, frameHeight].every(Number.isFinite) || frameWidth <= 0 || frameHeight <= 0) {
                link.hidden = true;
                continue;
            }
            const imageLeft = bounds.left - parentBounds.left + (bounds.width - width * scale) / 2;
            const imageTop = bounds.top - parentBounds.top + (bounds.height - height * scale) / 2;
            const hitWidth = Math.min(parentBounds.width, frameWidth * scale);
            const hitHeight = Math.min(parentBounds.height, Math.max(44, frameHeight * scale));
            const centerX = imageLeft + (frameX + frameWidth / 2) * scale;
            const centerY = imageTop + (frameY + frameHeight / 2) * scale;
            const left = Math.max(0, Math.min(parentBounds.width - hitWidth, centerX - hitWidth / 2));
            const top = Math.max(0, Math.min(parentBounds.height - hitHeight, centerY - hitHeight / 2));
            Object.assign(link.style, {
                left: `${left}px`, top: `${top}px`, width: `${hitWidth}px`, height: `${hitHeight}px`
            });
            link.hidden = false;
        }
    }

    const resizeObserver = frameLinks.length && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(updateFrameLinks) : null;
    function observeFrameLinks() {
        if (!resizeObserver) return;
        resizeObserver.observe(canvas);
        if (viewport && viewport !== canvas) resizeObserver.observe(viewport);
    }

    function updateControls() {
        playButton.disabled = !ready;
        replayButton.disabled = !ready;
        scrubber.disabled = !ready;
        saveFrameButton.disabled = !ready;
        fullscreenButton.disabled = !ready || !shell.requestFullscreen;
        for (const button of [...chapterButtons, ...reviewButtons]) button.disabled = !ready;
        playButton.textContent = playing ? 'Pause' : position >= duration ? 'Play again' : 'Play';
        playButton.setAttribute('aria-label', playing ? 'Pause animation' : 'Play animation');
        scrubber.value = String(position);
        const chapter = currentChapter();
        scrubber.setAttribute('aria-valuetext', `${position.toFixed(1)} of ${duration} seconds, ${chapter.label}`);
        timeOutput.textContent = `${position.toFixed(1)} / ${duration.toFixed(1)}s`;
        chapterOutput.textContent = chapter.label;
        for (const button of chapterButtons) {
            if (button.dataset.chapterId === chapter.id) button.setAttribute('aria-current', 'step');
            else button.removeAttribute('aria-current');
        }
    }

    function disposeWorld() {
        const previous = world;
        world = null;
        try { previous?.dispose(); }
        catch (error) { console.warn('The explainer could not release every render resource.', error); }
    }

    function showFailure(error) {
        ++generation;
        playing = false;
        ready = false;
        cancelAnimationFrame(pendingFrame);
        pendingFrame = 0;
        disposeWorld();
        resizeObserver?.disconnect();
        canvas.hidden = true;
        status.textContent = 'The 3D player is unavailable in this browser. You can still follow the complete story in the scene outline below.';
        status.hidden = false;
        updateControls();
        updateFrameLinks();
        console.warn('The animation player could not render.', error);
    }

    function draw(force = false) {
        if (!world) return false;
        const frame = Math.min(Math.floor(position * fps + 1e-7), Math.round(duration * fps));
        if (!force && frame === lastRenderedFrame) return true;
        try {
            world.renderAt(position >= duration ? duration : frame / fps);
            lastRenderedFrame = frame;
            return true;
        } catch (error) {
            showFailure(error);
            return false;
        }
    }

    function tick(now) {
        pendingFrame = 0;
        if (!playing || !world) return;
        position = currentPosition(now);
        if (!draw()) return;
        if (position >= duration) playing = false;
        updateControls();
        if (playing) pendingFrame = requestAnimationFrame(tick);
    }

    function pause(render = true) {
        position = currentPosition(performance.now());
        playing = false;
        cancelAnimationFrame(pendingFrame);
        pendingFrame = 0;
        if (render) draw();
        updateControls();
    }

    function seek(value) {
        pause(false);
        position = clampTime(value);
        draw(true);
        updateControls();
    }

    function play() {
        if (!ready || playing || disposed || document.hidden) return;
        if (position >= duration) seek(0);
        if (!ready) return;
        playing = true;
        playbackOffset = position;
        startedAt = performance.now();
        controlStatus.textContent = '';
        updateControls();
        pendingFrame = requestAnimationFrame(tick);
    }

    playButton.addEventListener('click', () => playing ? pause() : play(), { signal: events.signal });
    replayButton.addEventListener('click', () => { seek(0); play(); }, { signal: events.signal });
    scrubber.addEventListener('input', () => seek(Number(scrubber.value)), { signal: events.signal });
    for (const button of chapterButtons) {
        button.addEventListener('click', () => {
            const chapter = chapters.find(item => item.id === button.dataset.chapterId);
            if (chapter) seek(chapter.preview);
        }, { signal: events.signal });
    }
    for (const button of reviewButtons) {
        button.addEventListener('click', () => seek(Number(button.dataset.reviewTime)), { signal: events.signal });
    }

    canvas.addEventListener('keydown', event => {
        if (!ready) return;
        switch (event.key) {
            case ' ': playing ? pause() : play(); break;
            case 'ArrowLeft': seek(currentPosition(performance.now()) - .5); break;
            case 'ArrowRight': seek(currentPosition(performance.now()) + .5); break;
            case 'Home': seek(0); break;
            case 'End': seek(duration); break;
            default: return;
        }
        event.preventDefault();
    }, { signal: events.signal });

    fullscreenButton.addEventListener('click', async () => {
        try {
            if (document.fullscreenElement === shell) await document.exitFullscreen();
            else await shell.requestFullscreen();
            controlStatus.textContent = '';
        } catch {
            controlStatus.textContent = 'Fullscreen is unavailable in this browser. You can keep watching here.';
        }
    }, { signal: events.signal });
    document.addEventListener('fullscreenchange', () => {
        fullscreenButton.textContent = document.fullscreenElement === shell ? 'Exit fullscreen' : 'Fullscreen';
        updateFrameLinks();
    }, { signal: events.signal });
    window.addEventListener('resize', updateFrameLinks, { signal: events.signal });

    saveFrameButton.addEventListener('click', async () => {
        pause(false);
        if (!draw(true) || !world) return;
        const capturedWorld = world;
        const capturedGeneration = generation;
        const capturedPosition = position;
        try {
            const image = capturedWorld.screenshot ? await capturedWorld.screenshot() : canvas.toDataURL('image/png');
            if (capturedGeneration !== generation || disposed) return;
            const url = typeof image === 'string' ? image : URL.createObjectURL(image);
            if (typeof image !== 'string') downloadUrls.add(url);
            const link = document.createElement('a');
            link.href = url;
            const frame = Math.min(Math.round(duration * fps) - 1, Math.floor(capturedPosition * fps + 1e-7));
            link.download = `${downloadName}-frame-${String(frame).padStart(4, '0')}.png`;
            link.click();
            if (typeof image !== 'string') {
                const timer = setTimeout(() => {
                    URL.revokeObjectURL(url);
                    downloadUrls.delete(url);
                    downloadTimers.delete(timer);
                }, 1000);
                downloadTimers.add(timer);
            }
            controlStatus.textContent = `Saved the frame at ${capturedPosition.toFixed(1)} seconds.`;
        } catch {
            controlStatus.textContent = 'This frame could not be saved. You can still inspect it in the player.';
        }
    }, { signal: events.signal });

    canvas.addEventListener('webglcontextlost', event => {
        event.preventDefault();
        showFailure(new Error('WebGL context lost.'));
    }, { signal: events.signal });
    document.addEventListener('visibilitychange', () => {
        if (document.hidden && playing) pause();
    }, { signal: events.signal });

    async function initialize() {
        const currentGeneration = ++generation;
        ready = false;
        status.hidden = false;
        status.textContent = 'Preparing the story…';
        canvas.hidden = false;
        updateControls();
        updateFrameLinks();
        try {
            const { timeline, createExplainer } = await loadModules();
            if (document.fonts?.ready) await document.fonts.ready;
            if (currentGeneration !== generation || disposed) return false;
            duration = timeline.DURATION;
            fps = timeline.FPS;
            chapters = timeline.CHAPTERS;
            scrubber.max = String(duration);
            scrubber.step = String(1 / fps);
            width = timeline.WIDTH;
            height = timeline.HEIGHT;
            canvas.width = width;
            canvas.height = height;
            const created = await createExplainer(canvas);
            if (currentGeneration !== generation || disposed) { created.dispose(); return false; }
            world = created;
            lastRenderedFrame = -1;
            position = clampTime(position);
            if (!draw(true)) return false;
            ready = true;
            status.hidden = true;
            updateControls();
            observeFrameLinks();
            updateFrameLinks();
            return true;
        } catch (error) {
            if (currentGeneration === generation && !disposed) showFailure(error);
            return false;
        }
    }

    function releasePage() {
        pause(false);
        ++generation;
        ready = false;
        disposeWorld();
        resizeObserver?.disconnect();
        downloadTimers.forEach(timer => clearTimeout(timer));
        downloadTimers.clear();
        downloadUrls.forEach(url => URL.revokeObjectURL(url));
        downloadUrls.clear();
        updateControls();
        updateFrameLinks();
    }

    function dispose() {
        if (disposed) return;
        releasePage();
        disposed = true;
        events.abort();
    }

    window.addEventListener('pagehide', event => {
        if (event.persisted) releasePage();
        else dispose();
    }, { signal: events.signal });
    window.addEventListener('pageshow', event => {
        if (event.persisted && !disposed) initialization = initialize();
    }, { signal: events.signal });

    updateControls();
    initialization = initialize();
    return { play, pause, seek, dispose, get ready() { return initialization; } };
}
