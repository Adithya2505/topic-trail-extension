// An explicitly labeled UI preview, never used as a fallback for live searches.
export const SAMPLE_VIDEOS = [
  { id: 'aircAruvnKk', title: 'But what is a neural network? | Deep learning chapter 1', channel: '3Blue1Brown', seconds: 1153, reasons: ['A sample starting point for a visual introduction to neural networks'] },
  { id: 'IHZwWFHWa-w', title: 'Gradient descent, how neural networks learn | Deep learning chapter 2', channel: '3Blue1Brown', seconds: 1261, reasons: ['A sample follow-up on how a network learns'] },
  { id: 'Ilg3gGewQ5U', title: 'What is backpropagation really doing? | Deep learning chapter 3', channel: '3Blue1Brown', seconds: 834, reasons: ['A sample next step into the training process'] },
].map(v => ({ ...v, thumbnail: `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`, views: null, publishedAt: '', captions: false, description: '' }));
