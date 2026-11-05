// Responde os itens OK restantes e avança as seis seções do template da demo.
for (let section = 0; section < 6; section += 1) {
  output.commands.push({
    repeat: {
      while: { visible: { text: "OK", index: 0 } },
      commands: [{ tapOn: { text: "OK", index: 0 } }],
    },
  });
  output.commands.push({ tapOn: { id: "next-section" } });
}
