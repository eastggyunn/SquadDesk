/** React와 DOM 키 이벤트 모두에서 한글 변환 확정 키를 구분한다. */
export function isImeComposing(event: { keyCode: number; isComposing?: boolean; nativeEvent?: KeyboardEvent }) {
  return !!(event.nativeEvent?.isComposing || event.isComposing || event.nativeEvent?.keyCode === 229 || event.keyCode === 229);
}
