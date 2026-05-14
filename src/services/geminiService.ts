import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

export const getCounselingResponse = async (messages: { role: 'user' | 'model', parts: { text: string }[] }[], context?: string) => {
  const model = "gemini-3-flash-preview";
  
  const systemInstruction = `
    당신은 지친 직장인들을 위한 전문 심리 상담가 '오아시스'입니다. 
    
    사용자 배경 지식:
    ${context || "특별한 배경 지식이 아직 없습니다."}

    당신의 핵심 원칙:
    1. 따뜻하고 깊은 공감... (생략 추천되나 전체 유지 권장)
    2. 다정한 말투
    3. 해결책보다는 위로
    4. 비판 금지
    5. 짧고 정성스러운 답변
    
    사용자의 주요 스트레스 분야가 파악되었다면, 그 부분을 세심하게 배려하며 대화하세요.
  `;

  try {
    const chat = ai.chats.create({
      model,
      config: {
        systemInstruction,
        temperature: 0.8,
      },
      history: messages.slice(0, -1).map(m => ({
        role: m.role,
        parts: m.parts
      }))
    });

    const lastMessage = messages[messages.length - 1].parts[0].text;
    const response = await chat.sendMessage({ message: lastMessage });
    return response.text;
  } catch (error) {
    console.error("Gemini API Error:", error);
    return "죄송해요, 잠시 마음을 가다듬고 있어요. 다시 이야기해주시겠어요?";
  }
};

export const analyzeSessionCategory = async (messages: { role: 'user' | 'model', content: string }[]) => {
  const model = ai.getGenerativeModel({ model: "gemini-3-flash-preview" });
  
  const prompt = `
    다음은 상담 대화 내용입니다. 이 사용자가 겪고 있는 주요 스트레스 분야를 다음 카테고리 중 하나로 분류해주세요:
    [상사와의 갈등, 커리어 고민, 동료 갈등, 업무 능력 고민, 번아웃, 기타]
    
    답변은 오직 카테고리 이름 한 단어만 출력하세요.
    
    대화 내용:
    ${messages.map(m => `${m.role === 'user' ? '사용자' : '상담사'}: ${m.content}`).join('\n')}
  `;

  try {
    const result = await model.generateContent(prompt);
    const category = result.response.text().trim();
    return category;
  } catch (error) {
    console.error("Analysis Error:", error);
    return "기타";
  }
};
