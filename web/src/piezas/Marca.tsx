/** Una K hecha de nodos y enlaces: tres puntas que se encuentran en un mismo nodo. */
export const Marca = ({ tam = 30 }: { tam?: number }) => (
  <svg width={tam} height={tam} viewBox="0 0 32 32" aria-hidden="true">
    <g fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
      <path d="M7 5v22M12.500 16 24.500 5.500M12.500 16l12 10.500M7 16h5" />
    </g>
    <circle cx="12.500" cy="16" r="4.600" fill="var(--marca-alta)" />
    <g fill="currentColor">
      <circle cx="7" cy="5" r="3" />
      <circle cx="7" cy="27" r="3" />
      <circle cx="25" cy="5.500" r="3" />
      <circle cx="25" cy="26.500" r="3" />
    </g>
  </svg>
);
