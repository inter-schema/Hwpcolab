export class CoordinateSystem {
  public static pageToScreen(
    pageX: number,
    pageY: number,
    zoom: number,
    pageLeft: number,
    pageTop: number,
  ): { x: number; y: number } {
    return {
      x: pageLeft + pageX * zoom,
      y: pageTop + pageY * zoom,
    };
  }

  public static screenToPage(
    screenX: number,
    screenY: number,
    zoom: number,
    pageLeft: number,
    pageTop: number,
  ): { x: number; y: number } {
    const safeZoom = zoom || 1;
    return {
      x: (screenX - pageLeft) / safeZoom,
      y: (screenY - pageTop) / safeZoom,
    };
  }
}
