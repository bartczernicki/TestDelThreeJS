import { mountMotionPlayer } from './motion-player.js';

mountMotionPlayer({
    prefix: 'decision-intelligence',
    async loadModules() {
        const [timeline, { createExplainer }] = await Promise.all([
            import('./decision-intelligence-timeline.js'),
            import('./decision-intelligence-world.js')
        ]);
        return { timeline, createExplainer };
    }
});
