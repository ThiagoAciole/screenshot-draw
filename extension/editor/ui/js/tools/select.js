/**
 * Selection and move. Drag on empty image to rubber-band select; drag objects to move them.
 * Pan is handled by the viewport (Space, middle button or Alt), so it never conflicts with drawing.
 */
export const selectTool = {
  id: "select",
  label: "Selecionar",

  activate(ctx) {
    ctx.canvas.selection = true;
    ctx.canvas.defaultCursor = "default";
  },

  deactivate() {},

  getPanel(ctx, target) {
    if (target) {
      return { toolId: "select", title: "Selecionado", controls: [{ type: "text", text: "Use as opções ao lado para ajustar este objeto." }] };
    }
    return {
      toolId: "select",
      title: "Selecionar",
      controls: [
        {
          type: "text",
          text: "Clique em uma anotação para editar. Segure Espaço ou use o botão do meio para mover a imagem.",
        },
      ],
    };
  },

  setOption() {},
};
