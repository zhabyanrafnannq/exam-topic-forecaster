export type Signal = "hot" | "rising" | "stable" | "cooling";

export interface TopicResult {
  id: string;
  name: string;
  keywords: string[];
  probability: number;
  share_last_exam: number;
  share_series: number[];
  trend: number;
  support_years: number;
  coverage: number;
  appeared_in: number[];
  last_seen: number | null;
  gap_years: number | null;
  questions_total: number;
  evidence_terms: { term: string; weight: number }[];
  signal: Signal;
  rank: number;
  priority: "Wajib" | "Prioritas" | "Pelengkap" | "Rendah";
}

export interface AnalyzeResult {
  meta: {
    topics: number;
    exams: number;
    questions_detected: number;
    questions_matched: number;
    match_rate: number;
    years: number[];
    avg_questions_per_exam: number;
    engine: string;
    weights: Record<string, number>;
    params: Record<string, number>;
    input_files?: string[];
  };
  topics: TopicResult[];
  matrix: {
    years: number[];
    rows: { id: string; name: string; values: number[] }[];
    counts: { id: string; name: string; values: number[] }[];
  };
  markov: {
    topics: { id: string; name: string }[];
    transitions: { from: string; to: string; prob: number }[];
    persistence: number;
  };
  assignments: {
    topic_id: string;
    topic: string;
    score: number;
    weight: number;
    year: number;
    file: string;
    preview: string;
  }[];
  top_terms: { term: string; weight: number }[];
  exams: { file: string; year: number; questions: number }[];
  warnings: string[];
  uncovered_topics: string[];
  study_plan: {
    hours_budget: number;
    blocks: {
      topic: string;
      share_of_study_time: number;
      expected_questions: number;
      reason: string;
    }[];
    note: string;
  };
}
