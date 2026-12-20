import glossary from "../data/purpose-zh.json";
const meanings: Record<string,string> = glossary;
export function purpose(id:string, zh?:string, original?:string) {
  if (id.startsWith("gh-") && /^gh-(?:[a-f0-9]{2})+$/i.test(id)) id = id.slice(3).replace(/../g, pair => String.fromCharCode(parseInt(pair,16)));
  return zh || (Object.hasOwn(meanings,id.toLowerCase()) ? meanings[id.toLowerCase()] : "") ||
    (original && /\p{Script=Han}/u.test(original) ? original : "");
}
const tasks: Record<string,string> = {
  "image-text-to-text":"结合图像和文字回答问题或生成描述","image-text-to-video":"根据图片与提示词生成视频",
  "text-generation":"根据上下文生成文本，用于续写、问答等任务","image-to-text":"从图像生成文字描述",
  "text-to-image":"根据文字生成图像","text-to-speech":"将文本合成为语音","any-to-any":"处理多种输入和输出形式，具体模态见模型卡",
  translation:"在不同语言之间翻译文本","video-text-to-text":"根据视频与文字回答问题",
  "sentence-similarity":"比较两段文字的语义相似程度","text-to-audio":"根据文本生成音频",
  "feature-extraction":"将输入转换为特征向量，供检索或分析使用","text-ranking":"按与查询的相关性为候选文本排序"
};
export function modelPurpose(model:{pipeline?:string|null;base?:string|null;id:string}) {
  return (tasks[model.pipeline ?? ""] || (model.base ? "基于 "+model.base+" 的模型权重，可下载到本地使用" : "模型权重仓库，文件与使用方法见模型卡"))+"。";
}

export function quotePurpose(q:{modalities?:string[];outputs?:string[]}) {
  const names:Record<string,string> = {text:"文本",image:"图像",audio:"音频",video:"视频",file:"文件"};
  const list=(values:string[]|undefined) => (values ?? ["text"]).map(v=>names[v] || v).join("、");
  return "支持输入"+list(q.modalities)+"，可输出"+list(q.outputs)+"。当前报价用于估算文本调用。";
}
