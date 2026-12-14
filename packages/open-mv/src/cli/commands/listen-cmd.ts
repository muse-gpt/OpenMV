import { writeFileSync } from 'node:fs';
import type { Cli } from '@wae/commander';
import { listeningPage } from '../../film/listening.js';

/** Compare synchronized WAV takes in one offline page. */
export function registerListenCommand(cli: Cli): void {
    cli.command('listen', 'cli.cmd.listen').actionCtx((options, _args, ctx) => {
        const [out, ...takes] = options._;
        if (!out || !out.toLowerCase().endsWith('.html') || takes.length < 2) {
            ctx.stderr('open-mv listen <review.html> <a.wav> <b.wav> [more.wav ...]');
            return 2;
        }
        try {
            writeFileSync(out, listeningPage(takes));
            ctx.stdout(out);
            return 0;
        } catch (error) {
            ctx.stderr(error instanceof Error ? error.message : String(error));
            return 1;
        }
    });
}
