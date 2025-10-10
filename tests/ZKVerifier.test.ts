import { describe, it, expect, beforeEach } from "vitest";
import { buffCV, uintCV } from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 100;
const ERR_INVALID_PROOF = 101;
const ERR_INVALID_PUBLIC_INPUT = 102;
const ERR_INVALID_VERIFICATION_KEY = 103;
const ERR_PROOF_ALREADY_EXISTS = 104;
const ERR_PROOF_NOT_FOUND = 105;
const ERR_INVALID_PROJECT_ID = 106;
const ERR_INVALID_ENERGY_SAVINGS = 110;
const ERR_INVALID_AUDIT_TIMESTAMP = 111;
const ERR_VERIFICATION_FAILED = 108;
const ERR_AUDIT_ALREADY_VERIFIED = 115;
const ERR_INVALID_PROOF_LENGTH = 113;
const ERR_MAX_PROOFS_EXCEEDED = 119;
const ERR_INVALID_VERIFIER_CONTRACT = 118;
const ERR_INVALID_THRESHOLD = 109;

interface Proof {
  projectId: number;
  proofHash: Uint8Array;
  publicInput: Uint8Array;
  verificationKey: Uint8Array;
  auditTimestamp: number;
  energySavings: number;
  status: boolean;
  verifier: string;
}

interface ProofVerification {
  verifiedTimestamp: number;
  verifier: string;
  result: boolean;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

class ZKVerifierMock {
  state: {
    nextProofId: number;
    maxProofs: number;
    verificationFee: number;
    verifierContract: string | null;
    energyThreshold: number;
    proofExpiry: number;
    proofs: Map<number, Proof>;
    proofsByProject: Map<number, number>;
    proofVerifications: Map<number, ProofVerification>;
  } = {
    nextProofId: 0,
    maxProofs: 10000,
    verificationFee: 500,
    verifierContract: null,
    energyThreshold: 1000,
    proofExpiry: 144,
    proofs: new Map(),
    proofsByProject: new Map(),
    proofVerifications: new Map(),
  };
  blockHeight: number = 0;
  caller: string = "ST1TEST";
  stxTransfers: Array<{ amount: number; from: string; to: string | null }> = [];

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      nextProofId: 0,
      maxProofs: 10000,
      verificationFee: 500,
      verifierContract: null,
      energyThreshold: 1000,
      proofExpiry: 144,
      proofs: new Map(),
      proofsByProject: new Map(),
      proofVerifications: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1TEST";
    this.stxTransfers = [];
  }

  setVerifierContract(contractPrincipal: string): Result<boolean> {
    if (contractPrincipal === "SP000000000000000000002Q6VF78") {
      return { ok: false, value: false };
    }
    if (this.state.verifierContract !== null) {
      return { ok: false, value: false };
    }
    this.state.verifierContract = contractPrincipal;
    return { ok: true, value: true };
  }

  setVerificationFee(newFee: number): Result<boolean> {
    if (!this.state.verifierContract) return { ok: false, value: false };
    this.state.verificationFee = newFee;
    return { ok: true, value: true };
  }

  setEnergyThreshold(newThreshold: number): Result<boolean> {
    if (!this.state.verifierContract) return { ok: false, value: false };
    if (newThreshold <= 0) return { ok: false, value: false };
    this.state.energyThreshold = newThreshold;
    return { ok: true, value: true };
  }

  submitProof(
    projectId: number,
    proofHash: Uint8Array,
    publicInput: Uint8Array,
    verificationKey: Uint8Array,
    energySavings: number
  ): Result<number> {
    if (this.state.nextProofId >= this.state.maxProofs) return { ok: false, value: ERR_MAX_PROOFS_EXCEEDED };
    if (projectId <= 0) return { ok: false, value: ERR_INVALID_PROJECT_ID };
    if (proofHash.length !== 32) return { ok: false, value: ERR_INVALID_PROOF_LENGTH };
    if (publicInput.length !== 64) return { ok: false, value: ERR_INVALID_PUBLIC_INPUT };
    if (verificationKey.length !== 128) return { ok: false, value: ERR_INVALID_VERIFICATION_KEY };
    if (energySavings < this.state.energyThreshold) return { ok: false, value: ERR_INVALID_ENERGY_SAVINGS };
    if (this.state.proofsByProject.has(projectId)) return { ok: false, value: ERR_PROOF_ALREADY_EXISTS };
    if (!this.state.verifierContract) return { ok: false, value: ERR_INVALID_VERIFIER_CONTRACT };

    this.stxTransfers.push({ amount: this.state.verificationFee, from: this.caller, to: this.state.verifierContract });

    const id = this.state.nextProofId;
    const proof: Proof = {
      projectId,
      proofHash,
      publicInput,
      verificationKey,
      auditTimestamp: this.blockHeight,
      energySavings,
      status: false,
      verifier: this.caller,
    };
    this.state.proofs.set(id, proof);
    this.state.proofsByProject.set(projectId, id);
    this.state.nextProofId++;
    return { ok: true, value: id };
  }

  getProof(id: number): Proof | null {
    return this.state.proofs.get(id) || null;
  }

  verifyProof(proofId: number): Result<boolean> {
    const proof = this.state.proofs.get(proofId);
    if (!proof) return { ok: false, value: false };
    if (proof.verifier !== this.caller) return { ok: false, value: false };
    if (this.blockHeight < proof.auditTimestamp || this.blockHeight > proof.auditTimestamp + this.state.proofExpiry) {
      return { ok: false, value: ERR_INVALID_AUDIT_TIMESTAMP };
    }
    if (proof.status) return { ok: false, value: ERR_AUDIT_ALREADY_VERIFIED };
    const mockHash1 = new Uint8Array([...proof.proofHash, ...proof.publicInput]);
    const mockHash2 = new Uint8Array(proof.verificationKey);
    if (mockHash1.length !== mockHash2.length) return { ok: false, value: ERR_VERIFICATION_FAILED };

    const updated: Proof = { ...proof, status: true };
    this.state.proofs.set(proofId, updated);
    this.state.proofVerifications.set(proofId, {
      verifiedTimestamp: this.blockHeight,
      verifier: this.caller,
      result: true,
    });
    return { ok: true, value: true };
  }

  getProofCount(): Result<number> {
    return { ok: true, value: this.state.nextProofId };
  }

  checkProofExistence(projectId: number): Result<boolean> {
    return { ok: true, value: this.state.proofsByProject.has(projectId) };
  }
}

describe("ZKVerifier", () => {
  let contract: ZKVerifierMock;

  beforeEach(() => {
    contract = new ZKVerifierMock();
    contract.reset();
  });

  it("submits a proof successfully", () => {
    contract.setVerifierContract("ST2TEST");
    const proofHash = new Uint8Array(32).fill(1);
    const publicInput = new Uint8Array(64).fill(2);
    const verificationKey = new Uint8Array(128).fill(3);
    const result = contract.submitProof(1, proofHash, publicInput, verificationKey, 1500);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);

    const proof = contract.getProof(0);
    expect(proof?.projectId).toBe(1);
    expect(proof?.energySavings).toBe(1500);
    expect(proof?.status).toBe(false);
    expect(contract.stxTransfers).toEqual([{ amount: 500, from: "ST1TEST", to: "ST2TEST" }]);
  });

  it("rejects duplicate proofs for project", () => {
    contract.setVerifierContract("ST2TEST");
    const proofHash = new Uint8Array(32).fill(1);
    const publicInput = new Uint8Array(64).fill(2);
    const verificationKey = new Uint8Array(128).fill(3);
    contract.submitProof(1, proofHash, publicInput, verificationKey, 1500);
    const result = contract.submitProof(1, proofHash, publicInput, verificationKey, 2000);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_PROOF_ALREADY_EXISTS);
  });

  it("rejects submission without verifier contract", () => {
    const proofHash = new Uint8Array(32).fill(1);
    const publicInput = new Uint8Array(64).fill(2);
    const verificationKey = new Uint8Array(128).fill(3);
    const result = contract.submitProof(1, proofHash, publicInput, verificationKey, 1500);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_VERIFIER_CONTRACT);
  });

  it("rejects invalid project id", () => {
    contract.setVerifierContract("ST2TEST");
    const proofHash = new Uint8Array(32).fill(1);
    const publicInput = new Uint8Array(64).fill(2);
    const verificationKey = new Uint8Array(128).fill(3);
    const result = contract.submitProof(0, proofHash, publicInput, verificationKey, 1500);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_PROJECT_ID);
  });

  it("rejects invalid energy savings", () => {
    contract.setVerifierContract("ST2TEST");
    const proofHash = new Uint8Array(32).fill(1);
    const publicInput = new Uint8Array(64).fill(2);
    const verificationKey = new Uint8Array(128).fill(3);
    const result = contract.submitProof(1, proofHash, publicInput, verificationKey, 500);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_ENERGY_SAVINGS);
  });

  it("rejects verification for non-existent proof", () => {
    contract.setVerifierContract("ST2TEST");
    const result = contract.verifyProof(99);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("rejects verification by non-verifier", () => {
    contract.setVerifierContract("ST2TEST");
    const proofHash = new Uint8Array(32).fill(1);
    const publicInput = new Uint8Array(64).fill(2);
    const verificationKey = new Uint8Array(128).fill(3);
    contract.submitProof(1, proofHash, publicInput, verificationKey, 1500);
    contract.caller = "ST3FAKE";
    const result = contract.verifyProof(0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("sets verification fee successfully", () => {
    contract.setVerifierContract("ST2TEST");
    const result = contract.setVerificationFee(1000);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.verificationFee).toBe(1000);
  });

  it("sets energy threshold successfully", () => {
    contract.setVerifierContract("ST2TEST");
    const result = contract.setEnergyThreshold(2000);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.energyThreshold).toBe(2000);
  });

  it("returns correct proof count", () => {
    contract.setVerifierContract("ST2TEST");
    const proofHash = new Uint8Array(32).fill(1);
    const publicInput = new Uint8Array(64).fill(2);
    const verificationKey = new Uint8Array(128).fill(3);
    contract.submitProof(1, proofHash, publicInput, verificationKey, 1500);
    contract.submitProof(2, proofHash, publicInput, verificationKey, 2000);
    const result = contract.getProofCount();
    expect(result.ok).toBe(true);
    expect(result.value).toBe(2);
  });

  it("checks proof existence correctly", () => {
    contract.setVerifierContract("ST2TEST");
    const proofHash = new Uint8Array(32).fill(1);
    const publicInput = new Uint8Array(64).fill(2);
    const verificationKey = new Uint8Array(128).fill(3);
    contract.submitProof(1, proofHash, publicInput, verificationKey, 1500);
    const result = contract.checkProofExistence(1);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const result2 = contract.checkProofExistence(99);
    expect(result2.ok).toBe(true);
    expect(result2.value).toBe(false);
  });

  it("rejects proof submission with max proofs exceeded", () => {
    contract.setVerifierContract("ST2TEST");
    contract.state.maxProofs = 1;
    const proofHash = new Uint8Array(32).fill(1);
    const publicInput = new Uint8Array(64).fill(2);
    const verificationKey = new Uint8Array(128).fill(3);
    contract.submitProof(1, proofHash, publicInput, verificationKey, 1500);
    const result = contract.submitProof(2, proofHash, publicInput, verificationKey, 2000);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_MAX_PROOFS_EXCEEDED);
  });

  it("rejects invalid verifier contract", () => {
    const result = contract.setVerifierContract("SP000000000000000000002Q6VF78");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });
});