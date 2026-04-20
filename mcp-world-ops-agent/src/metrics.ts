/**
 * Lightweight metrics collector.
 * Counters and histograms stored in memory.
 * Renders to Prometheus text exposition format via renderMetrics().
 */

// ---------------------------------------------------------------------------
// Counter
// ---------------------------------------------------------------------------

interface CounterEntry {
  labels: Record<string, string>;
  value: number;
}

class Counter {
  readonly name: string;
  readonly help: string;
  private entries: CounterEntry[] = [];

  constructor(name: string, help: string) {
    this.name = name;
    this.help = help;
  }

  inc(labels: Record<string, string> = {}, delta = 1): void {
    const existing = this.entries.find((e) => labelsMatch(e.labels, labels));
    if (existing) {
      existing.value += delta;
    } else {
      this.entries.push({ labels: { ...labels }, value: delta });
    }
  }

  render(): string {
    const lines: string[] = [`# HELP ${this.name} ${this.help}`, `# TYPE ${this.name} counter`];
    for (const e of this.entries) {
      lines.push(`${this.name}${renderLabels(e.labels)} ${e.value}`);
    }
    if (this.entries.length === 0) {
      lines.push(`${this.name} 0`);
    }
    return lines.join("\n");
  }
}

// ---------------------------------------------------------------------------
// Gauge
// ---------------------------------------------------------------------------

class Gauge {
  readonly name: string;
  readonly help: string;
  private value = 0;

  constructor(name: string, help: string) {
    this.name = name;
    this.help = help;
  }

  set(v: number): void {
    this.value = v;
  }

  inc(delta = 1): void {
    this.value += delta;
  }

  dec(delta = 1): void {
    this.value -= delta;
  }

  render(): string {
    return [`# HELP ${this.name} ${this.help}`, `# TYPE ${this.name} gauge`, `${this.name} ${this.value}`].join("\n");
  }
}

// ---------------------------------------------------------------------------
// Histogram (simple bucket-based)
// ---------------------------------------------------------------------------

const DEFAULT_BUCKETS = [1, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000];

class Histogram {
  readonly name: string;
  readonly help: string;
  private readonly bucketBounds: number[];
  private readonly series: Map<string, { buckets: number[]; sum: number; count: number }> = new Map();

  constructor(name: string, help: string, buckets?: number[]) {
    this.name = name;
    this.help = help;
    this.bucketBounds = buckets ?? DEFAULT_BUCKETS;
  }

  observe(labels: Record<string, string>, value: number): void {
    const key = JSON.stringify(labels);
    let s = this.series.get(key);
    if (!s) {
      s = { buckets: new Array(this.bucketBounds.length).fill(0), sum: 0, count: 0 };
      this.series.set(key, s);
    }
    s.sum += value;
    s.count += 1;
    for (let i = 0; i < this.bucketBounds.length; i++) {
      if (value <= this.bucketBounds[i]) {
        s.buckets[i]++;
      }
    }
  }

  render(): string {
    const lines: string[] = [`# HELP ${this.name} ${this.help}`, `# TYPE ${this.name} histogram`];
    for (const [key, s] of this.series) {
      const labels: Record<string, string> = JSON.parse(key);
      for (let i = 0; i < this.bucketBounds.length; i++) {
        lines.push(`${this.name}_bucket${renderLabels({ ...labels, le: String(this.bucketBounds[i]) })} ${s.buckets[i]}`);
      }
      lines.push(`${this.name}_bucket${renderLabels({ ...labels, le: "+Inf" })} ${s.count}`);
      lines.push(`${this.name}_sum${renderLabels(labels)} ${s.sum}`);
      lines.push(`${this.name}_count${renderLabels(labels)} ${s.count}`);
    }
    return lines.join("\n");
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function labelsMatch(a: Record<string, string>, b: Record<string, string>): boolean {
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  if (ka.length !== kb.length) return false;
  for (let i = 0; i < ka.length; i++) {
    if (ka[i] !== kb[i] || a[ka[i]] !== b[kb[i]]) return false;
  }
  return true;
}

function renderLabels(labels: Record<string, string>): string {
  const keys = Object.keys(labels);
  if (keys.length === 0) return "";
  const pairs = keys.map((k) => `${k}="${labels[k]}"`);
  return `{${pairs.join(",")}}`;
}

// ---------------------------------------------------------------------------
// Singleton registry
// ---------------------------------------------------------------------------

export const m = {
  agentConnected: new Gauge("agent_connected", "Whether the agent is connected to MCP (0/1)"),
  mcpReconnectCount: new Counter("mcp_reconnect_count", "Number of MCP reconnections"),
  mcpResyncCount: new Counter("mcp_resync_count", "Number of RESYNC_REQUEST sent"),
  intentsSentTotal: new Counter("intents_sent_total", "Total intents sent by type"),
  acksTotal: new Counter("acks_total", "Total ACKs received by accepted/reason/type"),
  ackLatencyMs: new Histogram("ack_latency_ms", "ACK latency in ms by intent type"),
  jobsStartedTotal: new Counter("jobs_started_total", "Jobs started by kind"),
  jobsCompletedTotal: new Counter("jobs_completed_total", "Jobs completed by kind and status"),
  moveStepsTotal: new Counter("move_steps_total", "Total movement steps executed"),
  moveStepLatencyMs: new Histogram("move_step_latency_ms", "Latency per movement step in ms"),
  backpressureRejectionsTotal: new Counter("backpressure_rejections_total", "Requests rejected due to backpressure"),
};

export function renderMetrics(): string {
  return [
    m.agentConnected.render(),
    m.mcpReconnectCount.render(),
    m.mcpResyncCount.render(),
    m.intentsSentTotal.render(),
    m.acksTotal.render(),
    m.ackLatencyMs.render(),
    m.jobsStartedTotal.render(),
    m.jobsCompletedTotal.render(),
    m.moveStepsTotal.render(),
    m.moveStepLatencyMs.render(),
    m.backpressureRejectionsTotal.render(),
  ].join("\n\n") + "\n";
}
