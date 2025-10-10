(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-INVALID-PROOF u101)
(define-constant ERR-INVALID-PUBLIC-INPUT u102)
(define-constant ERR-INVALID-VERIFICATION-KEY u103)
(define-constant ERR-PROOF-ALREADY-EXISTS u104)
(define-constant ERR-PROOF-NOT-FOUND u105)
(define-constant ERR-INVALID-PROJECT-ID u106)
(define-constant ERR-INVALID-AUDIT-DATA u107)
(define-constant ERR-VERIFICATION-FAILED u108)
(define-constant ERR-INVALID-THRESHOLD u109)
(define-constant ERR-INVALID-ENERGY-SAVINGS u110)
(define-constant ERR-INVALID-AUDIT-TIMESTAMP u111)
(define-constant ERR-PROOF-EXPIRED u112)
(define-constant ERR-INVALID-PROOF-LENGTH u113)
(define-constant ERR-INVALID-PUBLIC-SIGNAL u114)
(define-constant ERR-AUDIT-ALREADY_VERIFIED u115)
(define-constant ERR-INVALID-CIRCUIT u116)
(define-constant ERR-INVALID-PROOF_FORMAT u117)
(define-constant ERR-INVALID_VERIFIER_CONTRACT u118)
(define-constant ERR_MAX_PROOFS_EXCEEDED u119)
(define-constant ERR_INVALID_STATUS u120)

(define-data-var next-proof-id uint u0)
(define-data-var max-proofs uint u10000)
(define-data-var verification-fee uint u500)
(define-data-var verifier-contract (optional principal) none)
(define-data-var energy-threshold uint u1000)
(define-data-var proof-expiry uint u144)

(define-map proofs
  uint
  {
    project-id: uint,
    proof-hash: (buff 32),
    public-input: (buff 64),
    verification-key: (buff 128),
    audit-timestamp: uint,
    energy-savings: uint,
    status: bool,
    verifier: principal
  }
)

(define-map proofs-by-project
  uint
  uint
)

(define-map proof-verifications
  uint
  {
    verified-timestamp: uint,
    verifier: principal,
    result: bool
  }
)

(define-read-only (get-proof (id uint))
  (map-get? proofs id)
)

(define-read-only (get-proof-verification (id uint))
  (map-get? proof-verifications id)
)

(define-read-only (is-proof-registered (project-id uint))
  (is-some (map-get? proofs-by-project project-id))
)

(define-private (validate-project-id (project-id uint))
  (if (> project-id u0)
      (ok true)
      (err ERR-INVALID-PROJECT-ID))
)

(define-private (validate-proof-hash (hash (buff 32)))
  (if (is-eq (len hash) u32)
      (ok true)
      (err ERR-INVALID-PROOF-LENGTH))
)

(define-private (validate-public-input (input (buff 64)))
  (if (is-eq (len input) u64)
      (ok true)
      (err ERR-INVALID-PUBLIC-INPUT))
)

(define-private (validate-verification-key (key (buff 128)))
  (if (is-eq (len key) u128)
      (ok true)
      (err ERR-INVALID-VERIFICATION-KEY))
)

(define-private (validate-audit-timestamp (ts uint))
  (if (and (>= ts block-height) (<= ts (+ block-height u144)))
      (ok true)
      (err ERR-INVALID-AUDIT-TIMESTAMP))
)

(define-private (validate-energy-savings (savings uint))
  (if (>= savings (var-get energy-threshold))
      (ok true)
      (err ERR-INVALID-ENERGY-SAVINGS))
)

(define-private (validate-principal (p principal))
  (if (not (is-eq p 'SP000000000000000000002Q6VF78))
      (ok true)
      (err ERR-NOT-AUTHORIZED))
)

(define-private (mock-zk-verify (proof-hash (buff 32)) (public-input (buff 64)) (verification-key (buff 128)))
  (let ((mock-result (hash160 (concat proof-hash public-input))))
    (if (is-eq mock-result (hash160 verification-key))
        (ok true)
        (err ERR-VERIFICATION-FAILED))
  )
)

(define-public (set-verifier-contract (contract-principal principal))
  (begin
    (try! (validate-principal contract-principal))
    (asserts! (is-none (var-get verifier-contract)) (err ERR_INVALID_VERIFIER_CONTRACT))
    (var-set verifier-contract (some contract-principal))
    (ok true)
  )
)

(define-public (set-max-proofs (new-max uint))
  (begin
    (asserts! (> new-max u0) (err ERR_MAX_PROOFS_EXCEEDED))
    (asserts! (is-some (var-get verifier-contract)) (err ERR_INVALID_VERIFIER_CONTRACT))
    (var-set max-proofs new-max)
    (ok true)
  )
)

(define-public (set-verification-fee (new-fee uint))
  (begin
    (asserts! (>= new-fee u0) (err ERR-INVALID-PROOF_FORMAT))
    (asserts! (is-some (var-get verifier-contract)) (err ERR_INVALID_VERIFIER_CONTRACT))
    (var-set verification-fee new-fee)
    (ok true)
  )
)

(define-public (set-energy-threshold (new-threshold uint))
  (begin
    (asserts! (> new-threshold u0) (err ERR_INVALID-THRESHOLD))
    (asserts! (is-some (var-get verifier-contract)) (err ERR_INVALID_VERIFIER_CONTRACT))
    (var-set energy-threshold new-threshold)
    (ok true)
  )
)

(define-public (submit-proof
  (project-id uint)
  (proof-hash (buff 32))
  (public-input (buff 64))
  (verification-key (buff 128))
  (energy-savings uint)
)
  (let (
        (next-id (var-get next-proof-id))
        (current-max (var-get max-proofs))
        (verifier (var-get verifier-contract))
      )
    (asserts! (< next-id current-max) (err ERR_MAX_PROOFS_EXCEEDED))
    (try! (validate-project-id project-id))
    (try! (validate-proof-hash proof-hash))
    (try! (validate-public-input public-input))
    (try! (validate-verification-key verification-key))
    (try! (validate-energy-savings energy-savings))
    (asserts! (is-none (map-get? proofs-by-project project-id)) (err ERR_PROOF_ALREADY-EXISTS))
    (let ((verifier-recipient (unwrap! verifier (err ERR_INVALID_VERIFIER_CONTRACT))))
      (try! (stx-transfer? (var-get verification-fee) tx-sender verifier-recipient))
    )
    (map-set proofs next-id
      {
        project-id: project-id,
        proof-hash: proof-hash,
        public-input: public-input,
        verification-key: verification-key,
        audit-timestamp: block-height,
        energy-savings: energy-savings,
        status: false,
        verifier: tx-sender
      }
    )
    (map-set proofs-by-project project-id next-id)
    (var-set next-proof-id (+ next-id u1))
    (print { event: "proof-submitted", id: next-id })
    (ok next-id)
  )
)

(define-public (verify-proof (proof-id uint))
  (let ((proof (map-get? proofs proof-id)))
    (match proof
      p
        (begin
          (asserts! (is-eq (get verifier p) tx-sender) (err ERR-NOT-AUTHORIZED))
          (try! (validate-audit-timestamp (get audit-timestamp p)))
          (asserts! (not (get status p)) (err ERR_AUDIT_ALREADY_VERIFIED))
          (try! (mock-zk-verify (get proof-hash p) (get public-input p) (get verification-key p)))
          (map-set proofs proof-id (merge p { status: true }))
          (map-set proof-verifications proof-id
            {
              verified-timestamp: block-height,
              verifier: tx-sender,
              result: true
            }
          )
          (print { event: "proof-verified", id: proof-id })
          (ok true)
        )
      (err ERR_PROOF-NOT-FOUND)
    )
  )
)

(define-public (get-proof-count)
  (ok (var-get next-proof-id))
)

(define-public (check-proof-existence (project-id uint))
  (ok (is-proof-registered project-id))
)