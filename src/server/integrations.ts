/*
 * Integration points for systems that are planned but deliberately NOT built yet.
 * Types only: nothing here runs. docs/ARCHITECTURE.md explains where each one attaches.
 */
import type { Inquiry, InquirySink } from './inquiries'

export type Crm = InquirySink & { updateStatus(reference: string, status: string): Promise<void> }

/** Accounts, enterprise accounts and members. Permissions are always per project or per person. */
export interface Identity {
  session(request: Request): Promise<{ accountId: string; roles: string[]; projectIds: string[] } | null>
}

export type ReviewOutcome = 'approved' | 'pending-information' | 'modification-required' | 'under-review' | 'rejected'
export type QcOutcome = 'passed' | 'passed-with-notes' | 'review-required' | 'failed'

/** Cloud Lab: experiment management, quotation, scheduling and orders. */
export interface ExperimentManagement {
  createFromInquiry(inquiry: Inquiry): Promise<{ experimentId: string }>
  review(experimentId: string): Promise<ReviewOutcome>
  quotation(experimentId: string): Promise<{ quotationId: string; totalUsd: number; start: string; end: string }>
}

/** Every value shown in Instrument Atlas carries its origin. */
export type Provenance = 'verified' | 'estimated' | 'demonstration'
export interface InstrumentAtlasSource {
  events(experimentId: string): AsyncIterable<{ at: string; instrumentId: string; step: string; state: 'completed' | 'ongoing' | 'pending'; provenance: Provenance }>
}

/** Laboratory data management: versioned deliverables, released only after quality control. */
export interface LaboratoryData {
  deliverables(orderId: string): Promise<{ file: string; version: string; generatedAt: string; qc: QcOutcome }[]>
}

export interface PaymentGateway {
  /** For order payment and the membership application fee. Amounts come from the server, never from the browser. */
  createCheckout(input: { reference: string; amount: number; currency: 'JPY' | 'USD' }): Promise<{ url: string }>
}

/** API and MCP gateway. Actions in this list always wait for a person. */
export type HumanApprovalRequired = 'order-confirmation' | 'payment' | 'sample-processing' | 'experiment-initiation' | 'protocol-change'

/** Precision Health: kept separate from all other systems, one store and one model instance per person. */
export interface MemberHealth {
  assignTier(reference: string, tierId: string): Promise<{ memberId: string }>
  secureUploadUrl(memberId: string): Promise<string>
  modelInstance(memberId: string): Promise<{ instanceId: string; baselineAt: string | null }>
}
