'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { NAV } from '../DepartmentNav';
import { useLocale } from '@/lib/i18n';
import { useTransitionLink } from '@/lib/transitions';

export function HeaderDepartmentRail() {
  const pathname = usePathname();
  const { t } = useLocale();
  const transitionLink = useTransitionLink();

  return (
    <nav
      className="no-scrollbar hidden items-center gap-1 overflow-x-auto px-3 md:flex lg:hidden"
      aria-label={t('chrome.header.departments')}
    >
      {NAV.map((item) => {
        const active =
          item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={(e) => transitionLink(e, item.href)}
            aria-current={active ? 'page' : undefined}
            className={`pressable relative shrink-0 px-3 py-2 text-body-emphasis after:absolute after:-inset-y-1 after:content-[''] ${
              active ? 'text-text-primary' : 'text-text-secondary'
            }`}
          >
            {t(`chrome.nav.${item.labelKey}`)}
            {active ? (
              <span
                className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-text-primary"
                aria-hidden
              />
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
