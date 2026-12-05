import { describe, expect, it } from 'vitest';
import { detectPromptCopy } from './pulse-prompt-guard';

describe('detectPromptCopy', () => {
  it('reads a prompt stored with HTML entities as the server does, so a copied prompt is caught before submitting', () => {
    const prompt = '<p>C&#244;ng ty TNHH Bao B&#236; Xanh c&#243; 20 nh&#226;n vi&#234;n. Gi&#225;m &#273;&#7889;c giao b&#7841;n chu&#7849;n b&#7883; b&#7897; h&#432;&#7899;ng d&#7851;n t&#236;m ki&#7871;m v&#224; l&#432;u th&#244;ng tin cho nh&#226;n vi&#234;n m&#7899;i.</p>';
    expect(detectPromptCopy('Công ty TNHH Bao Bì Xanh có 20 nhân viên. Giám đốc giao bạn chuẩn bị bộ hướng dẫn tìm kiếm và lưu thông tin cho nhân viên mới.', prompt)).toBe(true);
  });

  it('lets a real answer through', () => {
    const prompt = '<p>C&#244;ng ty TNHH Bao B&#236; Xanh c&#243; 20 nh&#226;n vi&#234;n. Gi&#225;m &#273;&#7889;c giao b&#7841;n chu&#7849;n b&#7883; b&#7897; h&#432;&#7899;ng d&#7851;n t&#236;m ki&#7871;m v&#224; l&#432;u th&#244;ng tin cho nh&#226;n vi&#234;n m&#7899;i.</p>';
    const answer = 'Tôi lập thư mục Hợp đồng/2026/Khách hàng, đặt tên tệp theo mẫu ngày_khách_loại, đối chiếu 3 nguồn giá giấy kraft trên trang của hiệp hội và chọn nguồn cập nhật tháng này.';
    expect(detectPromptCopy(answer, prompt)).toBe(false);
  });
});
