export interface Sample {
  readonly features: readonly number[];
  readonly active: boolean;
}

export interface Network {
  readonly hidden: readonly {
    readonly weights: readonly number[];
    readonly bias: number;
    readonly output: number;
  }[];
  readonly bias: number;
}

function forward(model: Network, features: readonly number[], activations: number[]) {
  let logit = model.bias;

  for (let j = 0; j < model.hidden.length; j++) {
    const unit = model.hidden[j]!;
    let sum = unit.bias;

    for (let k = 0; k < unit.weights.length; k++) sum += unit.weights[k]! * features[k]!;

    const h = Math.tanh(sum);
    activations[j] = h;
    logit += unit.output * h;
  }

  return 1 / (1 + Math.exp(-logit));
}

export function probability(model: Network, features: readonly number[]) {
  return forward(model, features, []);
}

/** Binary cross-entropy with seeded initialization and shuffled stochastic gradient descent. */
export function train(samples: readonly Sample[], seed = 42): Network {
  const first = samples[0];

  if (!first) throw new Error("No training pairs");

  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;

    return seed / 4294967296;
  }

  const init = () => random() - 0.5;

  const model = {
    bias: 0,
    hidden: Array.from({ length: 12 }, () => ({
      bias: 0,
      weights: first.features.map(init),
      output: init(),
    })),
  };

  const order = [...samples];
  const activations: number[] = [];

  for (let epoch = 0; epoch < 15; epoch++) {
    const rate = 0.04 / (1 + epoch * 0.2);

    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));

      [order[i], order[j]] = [order[j]!, order[i]!];
    }

    for (const { features, active } of order) {
      const step = rate * (forward(model, features, activations) - Number(active));

      model.bias -= step;

      for (let j = 0; j < model.hidden.length; j++) {
        const unit = model.hidden[j]!;
        const h = activations[j]!;
        const delta = step * unit.output * (1 - h * h);

        unit.output -= step * h;
        unit.bias -= delta;

        for (let k = 0; k < features.length; k++)
          unit.weights[k] = unit.weights[k]! - delta * features[k]!;
      }
    }
  }

  return model;
}
