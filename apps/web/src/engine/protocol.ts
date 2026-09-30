import type { Call, CandidateNote, GenerateInput, GenerateResult, ISODate, ValidateInput, ValidationResult, WhatWouldItTake } from '@rota/engine';

export type EngineRequest =
  | { id: number; kind: 'generate'; input: GenerateInput }
  | { id: number; kind: 'validate'; input: ValidateInput }
  | { id: number; kind: 'whatWouldItTake'; input: GenerateInput; current: Call[]; date: ISODate; slotId: string }
  | { id: number; kind: 'candidates'; input: ValidateInput; date: ISODate; slotId: string };

export type EngineResponse = { id: number; ok: true; result: unknown } | { id: number; ok: false; error: string };

export type { GenerateResult, ValidationResult, WhatWouldItTake, CandidateNote };
