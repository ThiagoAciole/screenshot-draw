/**
 * Central controller: resolves the active tool, routes canvas events to it,
 * and builds the descriptor for the contextual toolbar. Toolbars never call tools directly.
 */
const OWNER_PANEL_TOOLS = new Set(["select", "text", "shape"]);

export function createToolController({ canvas, store, tools, context, render }) {
  const registry = new Map(tools.map((tool) => [tool.id, tool]));

  function active() {
    return registry.get(store.get().tool.active);
  }

  function dispatch(method, ...args) {
    const tool = active();
    const handler = tool?.[method];
    if (typeof handler === "function") handler.call(tool, context, ...args);
  }

  /** The annotation the user has selected, if the current tool shows its owner's options. */
  function selectedAnnotation() {
    const current = store.get().tool.active;
    if (!OWNER_PANEL_TOOLS.has(current)) return null;
    const selected = canvas.getActiveObject();
    if (!selected || !selected.sdTool || selected.sdOverlay || selected.sdBase) return null;
    return { owner: registry.get(selected.sdTool), target: selected };
  }

  return {
    setActive(id) {
      if (!registry.has(id)) return;
      const previous = active();
      if (previous && previous.id === id) {
        render();
        return;
      }
      previous?.deactivate?.(context);
      store.update({ tool: { ...store.get().tool, active: id } });
      const next = active();
      next.activate?.(context);
      render();
    },

    get activeId() {
      return store.get().tool.active;
    },

    dispatch,

    /** Forwards a Fabric event to the active tool, or to the owner of the selected annotation. */
    describe() {
      const selection = selectedAnnotation();
      if (selection && selection.owner) return selection.owner.getPanel(context, selection.target);
      const tool = active();
      return tool.getPanel(context);
    },

    /** Routes a control change from the contextual toolbar to the tool that owns it. */
    setOption(toolId, key, value) {
      const tool = registry.get(toolId);
      if (!tool || typeof tool.setOption !== "function") return;
      tool.setOption(context, key, value);
    },

    /** Routes a button press from the contextual toolbar. */
    action(toolId, name) {
      const tool = registry.get(toolId);
      tool?.onAction?.(context, name);
    },

    /** Lets a tool handle a key first. Returns true when consumed. */
    handleKey(event) {
      const tool = active();
      return Boolean(tool?.onKey?.(context, event));
    },

    tool(id) {
      return registry.get(id);
    },
  };
}
