import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Tabs, type TabItem } from './Tabs';

const items: TabItem[] = [
  { id: 'alpha', label: 'Alpha', content: <p>Alpha panel</p> },
  { id: 'beta', label: 'Beta', content: <p>Beta panel</p> },
  { id: 'gamma', label: 'Gamma', content: <p>Gamma panel</p> },
];

function selectedTab(label: string) {
  return screen.getByRole('tab', { name: label });
}

function panel() {
  return screen.getByRole('tabpanel');
}

afterEach(() => {
  document.documentElement.removeAttribute('dir');
});

describe('Tabs', () => {
  it('shows the first tab by default and wires tab to panel with id/aria-controls/aria-labelledby', () => {
    render(<Tabs items={items} />);
    expect(selectedTab('Alpha').getAttribute('aria-selected')).toBe('true');
    expect(panel().textContent).toContain('Alpha panel');
    expect(panel().getAttribute('aria-labelledby')).toBe(selectedTab('Alpha').id);
    expect(selectedTab('Alpha').getAttribute('aria-controls')).toBe(panel().id);
    // roving tabIndex: the active tab is 0, the others -1
    expect(selectedTab('Alpha').getAttribute('tabindex')).toBe('0');
    expect(selectedTab('Beta').getAttribute('tabindex')).toBe('-1');
    expect(selectedTab('Gamma').getAttribute('tabindex')).toBe('-1');
  });

  it('ArrowRight activates the next tab', () => {
    render(<Tabs items={items} />);
    fireEvent.keyDown(selectedTab('Alpha'), { key: 'ArrowRight' });
    expect(selectedTab('Beta').getAttribute('aria-selected')).toBe('true');
    expect(panel().textContent).toContain('Beta panel');
    expect(selectedTab('Beta').getAttribute('tabindex')).toBe('0');
    expect(selectedTab('Alpha').getAttribute('tabindex')).toBe('-1');
  });

  it('End activates the last tab', () => {
    render(<Tabs items={items} />);
    fireEvent.keyDown(selectedTab('Alpha'), { key: 'End' });
    expect(selectedTab('Gamma').getAttribute('aria-selected')).toBe('true');
    expect(panel().textContent).toContain('Gamma panel');
  });

  it('with document.dir = rtl, ArrowRight activates the previous tab', () => {
    render(<Tabs items={items} defaultTabId="beta" />);
    document.documentElement.dir = 'rtl';
    fireEvent.keyDown(selectedTab('Beta'), { key: 'ArrowRight' });
    expect(selectedTab('Alpha').getAttribute('aria-selected')).toBe('true');
    expect(panel().textContent).toContain('Alpha panel');
  });

  it('two Tabs on one page do not share ids', () => {
    render(
      <div>
        <Tabs items={items} />
        <Tabs items={items} />
      </div>,
    );
    const tabs = screen.getAllByRole('tab', { name: 'Alpha' });
    expect(tabs).toHaveLength(2);
    expect(tabs[0].id).not.toBe(tabs[1].id);
  });
});
