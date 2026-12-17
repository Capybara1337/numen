"""Tunes the student (Qwen3.5 2B) on the judged data with Unsloth LoRA, then merges it.

Runs inside WSL in ~/onchain-mind/venv. Usage:
  python train.py --name <the mind's name> [--data data/v1/train.jsonl] [--out ~/onchain-mind/runs/v1] [--epochs 2] [--limit N]
The name replaces {{NAME}} in every example, and --ticker (default: the name in capitals) replaces {{TICKER}}. The output folder holds the merged model with our chat template.
"""
import argparse, hashlib, json, os, random

TEMPLATE = (
    "{%- for m in messages -%}"
    "{{- '<|im_start|>' + m['role'] + '\\n' + m['content'] + '<|im_end|>\\n' -}}"
    "{%- endfor -%}"
    "{%- if add_generation_prompt -%}{{- '<|im_start|>assistant\\n' -}}{%- endif -%}"
)


def render(messages):
    return "".join(f"<|im_start|>{m['role']}\n{m['content']}<|im_end|>\n" for m in messages)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--name", required=True)
    ap.add_argument("--ticker", default=None, help="replaces {{TICKER}}; default is the name in capitals")
    ap.add_argument("--data", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "v1", "train.jsonl"))
    ap.add_argument("--student", default=os.path.expanduser("~/onchain-mind/student/Qwen3.5-2B"))
    ap.add_argument("--out", default=os.path.expanduser("~/onchain-mind/runs/v1"))
    ap.add_argument("--epochs", type=float, default=2)
    ap.add_argument("--lr", type=float, default=1e-4)
    ap.add_argument("--rank", type=int, default=64)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--max-len", type=int, default=3072)
    a = ap.parse_args()

    from unsloth import FastModel
    from unsloth.chat_templates import train_on_responses_only
    from datasets import Dataset
    from trl import SFTTrainer, SFTConfig
    import torch

    data_sha256 = hashlib.sha256(open(a.data, "rb").read()).hexdigest()   # numen's pick C (8 of 12): its soul holds this
    rows = [json.loads(l) for l in open(a.data, encoding="utf-8")]
    random.Random(3).shuffle(rows)
    if a.limit:
        rows = rows[: a.limit]
    ticker = a.ticker or a.name.upper()
    texts = [render([dict(m, content=m["content"].replace("{{NAME}}", a.name).replace("{{TICKER}}", ticker))
                     for m in r["messages"]]) for r in rows]
    print("examples", len(texts))

    model, proc = FastModel.from_pretrained(a.student, max_seq_length=a.max_len, load_in_4bit=False,
                                            load_in_16bit=True, full_finetuning=False)
    tok = getattr(proc, "tokenizer", proc)
    model = FastModel.get_peft_model(model, finetune_vision_layers=False, finetune_language_layers=True,
                                     finetune_attention_modules=True, finetune_mlp_modules=True,
                                     r=a.rank, lora_alpha=a.rank, lora_dropout=0, bias="none", random_state=3407)

    ds = Dataset.from_dict({"text": texts})
    cfg = SFTConfig(output_dir=a.out + "-ckpt", dataset_text_field="text", max_length=a.max_len, packing=False,
                    per_device_train_batch_size=8, gradient_accumulation_steps=2, num_train_epochs=a.epochs,
                    learning_rate=a.lr, lr_scheduler_type="cosine", warmup_ratio=0.03, weight_decay=0.0,
                    bf16=True, logging_steps=10, save_strategy="steps", save_steps=250, report_to="none", seed=3407)   # every checkpoint is kept: the first try kept two, and its half way state could not be looked at afterwards
    trainer = SFTTrainer(model=model, processing_class=tok, train_dataset=ds, args=cfg)
    trainer = train_on_responses_only(trainer, instruction_part="<|im_start|>user\n",
                                      response_part="<|im_start|>assistant\n")
    # after a restart, go on from the newest checkpoint (one every 250 steps) instead of starting over
    ck = a.out + "-ckpt"
    resume = os.path.isdir(ck) and any(d.startswith("checkpoint-") for d in os.listdir(ck))
    print("resuming from a checkpoint" if resume else "starting fresh")
    stats = trainer.train(resume_from_checkpoint=True if resume else None)
    print("train", stats)

    os.makedirs(a.out, exist_ok=True)
    model.save_pretrained_merged(a.out, proc, save_method="merged_16bit")
    # our template: plain turns, no thinking blocks, the same as the training text
    tc_path = os.path.join(a.out, "tokenizer_config.json")
    tc = json.load(open(tc_path, encoding="utf-8"))
    tc["chat_template"] = TEMPLATE
    json.dump(tc, open(tc_path, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    jt = os.path.join(a.out, "chat_template.jinja")
    open(jt, "w", encoding="utf-8").write(TEMPLATE)
    json.dump({"name": a.name, "examples": len(texts), "epochs": a.epochs, "lr": a.lr, "rank": a.rank,
               "data": os.path.abspath(a.data), "data_sha256": data_sha256, "loss": stats.training_loss},
              open(os.path.join(a.out, "run.json"), "w"), indent=1)
    print("saved", a.out)


if __name__ == "__main__":
    main()
