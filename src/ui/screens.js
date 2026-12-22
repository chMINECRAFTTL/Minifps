// 界面切换：所有全屏界面统一登记，避免各模块直接操作 DOM 显隐。

export function createScreens() {
  const nodes = new Map();
  document.querySelectorAll('.screen').forEach((node) => nodes.set(node.id, node));
  let current = null;

  return {
    show(id) {
      for (const [key, node] of nodes) {
        const active = key === id;
        node.classList.toggle('hidden', !active);
        if (active) current = key;
      }
    },
    hideAll() {
      for (const node of nodes.values()) node.classList.add('hidden');
      current = null;
    },
    get current() {
      return current;
    },
    isOpen() {
      return current !== null;
    },
  };
}
