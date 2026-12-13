import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import unusedImports from 'eslint-plugin-unused-imports';
import reactPlugin from 'eslint-plugin-react';

const baseConfigs = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores(['.next/**', 'out/**', 'build/**', 'next-env.d.ts']),
]);

function demoteErrorsToWarnings(configs) {
  return configs.map((config) => {
    if (!config.rules) return config;
    const newRules = { ...config.rules };
    for (const [ruleName, ruleConfig] of Object.entries(newRules)) {
      if (ruleConfig === 'error' || ruleConfig === 2) {
        newRules[ruleName] = 'warn';
      } else if (Array.isArray(ruleConfig)) {
        if (ruleConfig[0] === 'error' || ruleConfig[0] === 2) {
          newRules[ruleName] = ['warn', ...ruleConfig.slice(1)];
        }
      }
    }
    return { ...config, rules: newRules };
  });
}

const eslintConfig = [
  ...demoteErrorsToWarnings(baseConfigs),
  {
    plugins: {
      'unused-imports': unusedImports,
      react: reactPlugin,
    },
    rules: {
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': 'off',
      'unused-imports/no-unused-imports': 'warn',
      'unused-imports/no-unused-vars': [
        'warn',
        {
          vars: 'all',
          varsIgnorePattern: '^_',
          args: 'after-used',
          argsIgnorePattern: '^_',
        },
      ],
      'no-restricted-globals': [
        'error',
        {
          name: 'performance',
          message:
            'Undeclared `performance`, falling back to global. Did you forget to import or define it?',
        },
      ],
      'react-hooks/rules-of-hooks': 'warn',
      'react-hooks/exhaustive-deps': 'warn',
      'react/no-unknown-property': 'warn',
    },
  },
];

export default eslintConfig;
