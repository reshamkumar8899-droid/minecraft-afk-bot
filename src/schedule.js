'use strict';

/**
 * Scheduled commands, for example: SCHEDULED_COMMANDS=09:00 /daily; every 30m /sell all
 * A command that was due while the bot was offline runs once when it is back.
 */

const { log, warn } = require('./log');

const UNIT = { s: 1000, m: 60000, h: 3600000 };
const MIN_INTERVAL_MS = 10000;

/** Turns one entry into a job, or returns null when it is written wrong. */
function parse(entry, now) {
  const every = /^every\s+(\d+)\s*([smh])\s+(\S.*)$/i.exec(entry);
  if (every) {
    const interval = Math.max(MIN_INTERVAL_MS, Number(every[1]) * UNIT[every[2].toLowerCase()]);
    return { label: entry, command: every[3], next: now + interval, after: (t) => t + interval };
  }
  const daily = /^([01]?\d|2[0-3]):([0-5]\d)\s+(\S.*)$/.exec(entry);
  if (daily) {
    // The next moment the clock on this computer shows this time
    const after = (t) => {
      const d = new Date(t);
      d.setHours(Number(daily[1]), Number(daily[2]), 0, 0);
      if (d.getTime() <= t) {
        d.setDate(d.getDate() + 1);
        d.setHours(Number(daily[1]), Number(daily[2]), 0, 0); // again, for days when the clock changes
      }
      return d.getTime();
    };
    return { label: entry, command: daily[3], next: after(now), after };
  }
  return null;
}

class Schedule {
  constructor(entries, now = Date.now()) {
    this.jobs = [];
    for (const entry of entries) {
      const job = parse(entry, now);
      if (job) this.jobs.push(job);
      else warn(`SCHEDULED_COMMANDS: cannot read "${entry}". Use "09:00 /daily" or "every 30m /sell all".`);
    }
  }

  /** Returns the command that has waited longest, if any, and plans its next run. */
  take(now = Date.now()) {
    const [job] = this.jobs.filter((j) => j.next <= now).sort((a, b) => a.next - b.next);
    if (!job) return null;
    job.next = job.after(now);
    return job.command;
  }

  list() {
    return this.jobs.map(({ label, next }) => ({ label, next }));
  }
}

/** Call after login. Sends at most one command every 2 seconds, so the bot never spams. */
function run(schedule, session) {
  if (schedule.jobs.length === 0) return;
  session.timers.loop(
    () => {
      if (!session.bot.isAlive) return;
      const command = schedule.take();
      if (!command) return;
      session.bot.chat(command);
      log(`Scheduled command sent: ${command}`);
    },
    () => 2000,
    'schedule'
  );
}

module.exports = { Schedule, run };
