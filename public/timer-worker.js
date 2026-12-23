// Časovač mimo hlavného vlákna: kartu v pozadí prehliadač spomaľuje, worker nie.
onmessage = ({ data }) => setTimeout(() => postMessage(data.id), data.ms);
