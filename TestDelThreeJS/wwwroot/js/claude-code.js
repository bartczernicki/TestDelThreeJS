import { mountMotionPlayer } from './motion-player.js';

mountMotionPlayer({
    prefix: 'claude-code',
    async loadModules() {
        const [timeline, { createExplainer }] = await Promise.all([
            import('./claude-code-timeline.js'),
            import('./claude-code-world.js')
        ]);
        return { timeline, createExplainer };
    }
});
