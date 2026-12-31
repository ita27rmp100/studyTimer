// Ocean waves, generated in the browser from filtered noise. No audio files, no music.
const oceanWaves = (() => {
    const SAMPLE_RATE = 24000;
    const SEAM_SECONDS = 1;
    // Two loops of different lengths drift against each other, so the pattern
    // takes most of an hour to repeat instead of sounding like a short loop.
    const LOOP_LENGTHS = [47, 61];

    let context = null;
    let output = null;
    let playing = false;
    let volume = 0.5;
    let suspendId = null;

    function planWaves(length) {
        const count = Math.round(length / 10);
        const spacing = length / count;
        return Array.from({ length: count }, (_, i) => ({
            start: i * spacing + Math.random() * spacing * 0.35,
            rise: 2.6 + Math.random() * 1.6,
            fall: 2 + Math.random() * 1.2,
            height: 0.6 + Math.random() * 0.4,
            pan: Math.random() * 0.5 - 0.25
        }));
    }

    // Swell height at time t: a slow build, then a long wash back down the beach.
    function swellAt(waves, t, length, side) {
        let level = 0;
        for (const wave of waves) {
            const age = (((t - wave.start) % length) + length) % length;
            const shape = age < wave.rise
                ? Math.sin((age / wave.rise) * Math.PI / 2) ** 3
                : Math.exp(-(age - wave.rise) / wave.fall);
            level += shape * wave.height * (1 + side * wave.pan);
        }
        return Math.min(1.2, level);
    }

    // Works in short slices so the page never freezes while the sound is prepared.
    async function renderLoop(length) {
        const size = length * SAMPLE_RATE;
        const seam = SEAM_SECONDS * SAMPLE_RATE;
        const buffer = context.createBuffer(2, size, SAMPLE_RATE);
        const waves = planWaves(length);
        let sliceStart = performance.now();

        for (let channel = 0; channel < 2; channel++) {
            const data = buffer.getChannelData(channel);
            const side = channel === 0 ? -1 : 1;
            let rumble = 0, low1 = 0, low2 = 0, dc = 0;
            let swell = 0, coefficient = 0;

            for (let i = 0; i < size + seam; i++) {
                if (i % 4096 === 0 && performance.now() - sliceStart > 10) {
                    await new Promise((resolve) => setTimeout(resolve, 0));
                    sliceStart = performance.now();
                }
                if (i % 64 === 0) {
                    swell = swellAt(waves, i / SAMPLE_RATE, length, side);
                    // Taller water is brighter: open the filter as the wave breaks.
                    const cutoff = 260 + 3000 * Math.min(1, swell) ** 1.6;
                    coefficient = 1 - Math.exp(-2 * Math.PI * cutoff / SAMPLE_RATE);
                }
                const white = Math.random() * 2 - 1;
                rumble += 0.02 * (white - rumble);
                low1 += coefficient * (white - low1);
                low2 += coefficient * (low1 - low2);
                const mixed = rumble * 0.7 + low2 * (0.08 + 0.55 * swell);
                dc += 0.004 * (mixed - dc);
                const sample = mixed - dc;

                if (i < size) {
                    data[i] = sample;
                } else {
                    // Crossfade the overhang into the start so the loop has no click.
                    const k = i - size;
                    const angle = (k / seam) * Math.PI / 2;
                    data[k] = data[k] * Math.sin(angle) + sample * Math.cos(angle);
                }
            }
        }
        return buffer;
    }

    function setup() {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) return false;
        context = new AudioContextClass();
        output = context.createGain();
        output.gain.value = 0;
        output.connect(context.destination);
        startLoops();
        return true;
    }

    async function startLoops() {
        for (const length of LOOP_LENGTHS) {
            const buffer = await renderLoop(length);
            const source = context.createBufferSource();
            source.buffer = buffer;
            source.loop = true;
            source.connect(output);
            source.start();
        }
    }

    function fadeTo(level, seconds) {
        output.gain.cancelScheduledValues(context.currentTime);
        output.gain.setTargetAtTime(level, context.currentTime, seconds / 4);
    }

    return {
        play() {
            if (!context && !setup()) return;
            playing = true;
            clearTimeout(suspendId);
            context.resume().catch(() => {});
            fadeTo(volume, 2);
        },
        stop() {
            if (!context || !playing) return;
            playing = false;
            fadeTo(0, 1.5);
            suspendId = setTimeout(() => context.suspend(), 2500);
        },
        setVolume(value) {
            volume = value;
            if (playing) fadeTo(volume, 0.2);
        }
    };
})();
