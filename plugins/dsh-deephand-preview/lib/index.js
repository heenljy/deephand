/**
 * dsh-deephand-preview —— 宿主侧空壳。
 *
 * 没有宿主逻辑：存在的唯一目的是让 Loader 里有一行，
 * 从而让客户端模块系统扫描到本包的 dsh.client 并下发 ./client。
 */
export const name = 'dsh-deephand-preview'

export function apply() {
  // 无宿主行为
}