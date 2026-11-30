import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared';

export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      url: '/overview',
      title: (
        <span className="inline-flex items-center gap-1.5 font-medium">
          <span>18-794</span>
          <span
            aria-hidden="true"
            className="inline-block size-2 rounded-full border-[1.5px] border-current bg-white"
          />
          <span>Group 12</span>
        </span>
      ),
    },
  };
}
