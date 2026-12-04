import defaultMdxComponents from 'fumadocs-ui/mdx';
import { Callout } from 'fumadocs-ui/components/callout';
import { Step, Steps } from 'fumadocs-ui/components/steps';
import { Tab, Tabs } from 'fumadocs-ui/components/tabs';
import type { MDXComponents } from 'mdx/types';
import { VizFrame } from './viz-frame';
import { BrowserDemo } from './browser-demo';
import { PatchGrid } from './patch-grid';
import {
  AccuracyCurve,
  AlphaGrid,
  AlphaSweep,
  CropFlow,
  GeneratorGrid,
  MethodMap,
  Question,
  SplitTree,
  TwoWays,
} from './figures';

export function getMDXComponents(components?: MDXComponents) {
  return {
    ...defaultMdxComponents,
    Callout,
    Steps,
    Step,
    Tabs,
    Tab,
    VizFrame,
    BrowserDemo,
    PatchGrid,
    Question,
    GeneratorGrid,
    SplitTree,
    AlphaGrid,
    MethodMap,
    CropFlow,
    TwoWays,
    AlphaSweep,
    AccuracyCurve,
    ...components,
  } satisfies MDXComponents;
}

export const useMDXComponents = getMDXComponents;

declare global {
  type MDXProvidedComponents = ReturnType<typeof getMDXComponents>;
}
