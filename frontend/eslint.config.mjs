import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Upstream @react-bits registry components use render-time ref sync and img tags
  {
    files: [
      "src/components/Aurora.tsx",
      "src/components/SplitText.tsx",
      "src/components/AnimatedContent.tsx",
      "src/components/AnimatedList.tsx",
      "src/components/BorderGlow.tsx",
      "src/components/MagicBento.tsx",
      "src/components/TiltedCard.tsx",
    ],
    rules: {
      "react-hooks/refs": "off",
      "react-hooks/set-state-in-effect": "off",
      "@next/next/no-img-element": "off",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
