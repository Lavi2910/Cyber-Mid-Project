// The design's "404" drawing: two stroked fours around a vault door that stands for the zero.
export function VaultDrawing() {
  return (
    <svg
      className="vault-drawing"
      viewBox="0 0 560 260"
      role="img"
      aria-label="404, with a vault door as the zero"
    >
      <path className="vault-drawing__four" d="M104 34L26 168H144M112 110V226" />
      <path className="vault-drawing__four" d="M494 34L416 168H534M502 110V226" />

      <rect className="vault-drawing__hinge" x="376" y="84" width="18" height="30" rx="5" />
      <rect className="vault-drawing__hinge" x="376" y="146" width="18" height="30" rx="5" />

      <circle className="vault-drawing__rim" cx="280" cy="130" r="104" />
      <circle className="vault-drawing__gap" cx="280" cy="130" r="80" />
      <circle className="vault-drawing__door" cx="280" cy="130" r="68" />

      <g className="vault-drawing__bolts">
        <circle cx="280" cy="38" r="5" />
        <circle cx="345" cy="65" r="5" />
        <circle cx="372" cy="130" r="5" />
        <circle cx="345" cy="195" r="5" />
        <circle cx="280" cy="222" r="5" />
        <circle cx="215" cy="195" r="5" />
        <circle cx="188" cy="130" r="5" />
        <circle cx="215" cy="65" r="5" />
      </g>

      <path className="vault-drawing__wheel" d="M280 86V174M242 108L318 152M318 108L242 152" />
      <circle className="vault-drawing__hub" cx="280" cy="130" r="17" />
      <circle className="vault-drawing__rim" cx="280" cy="130" r="7" />
    </svg>
  );
}
