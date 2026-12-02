import { describe, expect, it } from 'vitest';
import { classifyDeviceLayout } from './useDeviceLayout';

describe('classifyDeviceLayout (#88)', () => {
  it('classifies smartphone portrait as mobile without tablet nav rail', () => {
    const info = classifyDeviceLayout({
      width: 390,
      height: 844,
      isCoarsePointer: true,
      maxTouchPoints: 5,
    });
    expect(info.device).toBe('mobile');
    expect(info.orientation).toBe('portrait');
    expect(info.isTouchCapable).toBe(true);
    expect(info.showTabletNavRail).toBe(false);
  });

  it('classifies narrow iPad Split View as mobile without tablet nav rail', () => {
    const info = classifyDeviceLayout({
      width: 500,
      height: 1024,
      isCoarsePointer: true,
      maxTouchPoints: 5,
    });
    expect(info.device).toBe('mobile');
    expect(info.orientation).toBe('portrait');
    expect(info.showTabletNavRail).toBe(false);
  });

  it('classifies iPad portrait as tablet portrait without tablet nav rail', () => {
    const info = classifyDeviceLayout({
      width: 820,
      height: 1180,
      isCoarsePointer: true,
      maxTouchPoints: 5,
    });
    expect(info.device).toBe('tablet');
    expect(info.orientation).toBe('portrait');
    expect(info.showTabletNavRail).toBe(false);
  });

  it('enables tablet nav rail on iPad Air/standard landscape', () => {
    const info = classifyDeviceLayout({
      width: 1180,
      height: 820,
      isCoarsePointer: true,
      maxTouchPoints: 5,
    });
    expect(info.device).toBe('tablet');
    expect(info.orientation).toBe('landscape');
    expect(info.showTabletNavRail).toBe(true);
  });

  it('enables tablet nav rail on iPad Pro 12.9-inch landscape', () => {
    const info = classifyDeviceLayout({
      width: 1366,
      height: 1024,
      isCoarsePointer: true,
      maxTouchPoints: 5,
    });
    expect(info.device).toBe('tablet');
    expect(info.orientation).toBe('landscape');
    expect(info.showTabletNavRail).toBe(true);
  });

  it('classifies non-touch laptop and wide desktop as desktop without tablet nav rail', () => {
    const laptop = classifyDeviceLayout({
      width: 1280,
      height: 800,
      isCoarsePointer: false,
      maxTouchPoints: 0,
    });
    expect(laptop.device).toBe('desktop');
    expect(laptop.orientation).toBe('landscape');
    expect(laptop.showTabletNavRail).toBe(false);

    const wideTouchDesktop = classifyDeviceLayout({
      width: 1600,
      height: 900,
      isCoarsePointer: true,
      maxTouchPoints: 10,
    });
    expect(wideTouchDesktop.device).toBe('desktop');
    expect(wideTouchDesktop.orientation).toBe('landscape');
    expect(wideTouchDesktop.showTabletNavRail).toBe(false);
  });
});
